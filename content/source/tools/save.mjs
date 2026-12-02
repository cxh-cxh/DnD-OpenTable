#!/usr/bin/env node
/**
 * save.mjs — campaign state, character sheets, session logs, backups.
 *
 * Campaign:
 *   node tools/save.mjs init
 *   node tools/save.mjs show
 *   node tools/save.mjs get world.location
 *   node tools/save.mjs set world.location "Stonebridge"
 *   node tools/save.mjs set flags.bellRinging true
 *   node tools/save.mjs log "The party arrived at the Broken Wheel."
 *   node tools/save.mjs new-session "The Bell in the Marsh"
 *   node tools/save.mjs backup
 *   node tools/save.mjs validate
 *
 * Quests / NPCs / clocks:
 *   node tools/save.mjs quest add "Find Tam" --objective "Search the toll house" --reward "50 gp"
 *   node tools/save.mjs quest done "Find Tam"
 *   node tools/save.mjs npc add maren --name "Maren Vell" --attitude neutral --location Stonebridge
 *   node tools/save.mjs npc set maren --attitude friendly --notes "Knows more than she says"
 *   node tools/save.mjs clock set thirdToll 4 --max 6 --label "The third toll at midnight"
 *
 * Characters:
 *   node tools/save.mjs char list
 *   node tools/save.mjs char new kael --name "Kael" --race Human --class Fighter --level 1
 *   node tools/save.mjs char show kael
 *   node tools/save.mjs char get kael combat.hp
 *   node tools/save.mjs char set kael abilities.str 16
 *   node tools/save.mjs char hp kael -4
 *   node tools/save.mjs char damage kael 7
 *   node tools/save.mjs char heal kael 5
 *   node tools/save.mjs char xp kael 150
 *   node tools/save.mjs char export kael
 *   node tools/save.mjs char import path/to/kael.json [new-id] [--force]
 *   node tools/save.mjs char delete kael
 *
 * Values are parsed as JSON when possible (numbers, true/false/null, objects),
 * otherwise treated as strings. Paths use dots and numeric indexes:
 *   attacks.0.name   inventory.2
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVES = path.join(ROOT, 'saves');
const CAMPAIGN = path.join(SAVES, 'campaign.json');
const CHARACTERS = path.join(SAVES, 'characters');
const SESSIONS = path.join(ROOT, 'sessions');
const BACKUPS = path.join(SAVES, 'backups');
const ROLLS = path.join(SAVES, 'rolls.jsonl');

const XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

const DEFAULT_CAMPAIGN = {
  version: 1,
  campaign: {
    name: 'The Bell in the Marsh',
    system: 'D&D 5e SRD',
    tone: 'Heroic fantasy, classic dungeon crawl, real stakes, no fudged dice.',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastPlayed: null,
  },
  session: { number: 1, title: 'Arrival at Stonebridge', log: 'sessions/001-arrival-at-stonebridge.md' },
  world: {
    currentLocation: 'Stonebridge — The Broken Wheel inn',
    region: 'The Mirefall Marches',
    inWorldDate: '13th of Harvest, 1147',
    timeOfDay: 'evening',
    weather: 'cold drizzle',
  },
  party: [],
  quests: [],
  npcs: [],
  flags: {},
  clocks: {},
  dmNotes: '',
};

function fail(msg) {
  throw new Error(msg);
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Serialize writes with an exclusive lock file. This prevents two agents /
 * parallel tool calls from clobbering campaign.json (lost updates).
 */
function withLock(fn) {
  ensureDirs();
  const lockFile = path.join(SAVES, '.lock');
  const started = Date.now();
  let fd;
  for (;;) {
    try {
      fd = fs.openSync(lockFile, 'wx');
      fs.writeFileSync(fd, String(process.pid), 'utf8');
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        const age = Date.now() - fs.statSync(lockFile).mtimeMs;
        if (age > 30000) {
          fs.rmSync(lockFile, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > 15000) {
        throw new Error('save.mjs is busy (lock held >15s). Another process may be writing; retry in a moment.');
      }
      sleep(50);
    }
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ }
  }
}

function ensureDirs() {
  fs.mkdirSync(SAVES, { recursive: true });
  fs.mkdirSync(CHARACTERS, { recursive: true });
  fs.mkdirSync(SESSIONS, { recursive: true });
}

function readJson(file, label) {
  if (!fs.existsSync(file)) fail(`${label} not found at ${path.relative(ROOT, file)} (run: node tools/save.mjs init)`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`${label} is not valid JSON: ${e.message}`);
  }
}

function writeJson(file, data) {
  ensureDirs();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function loadCampaign() {
  return readJson(CAMPAIGN, 'campaign');
}

function saveCampaign(c) {
  c.campaign.updatedAt = new Date().toISOString();
  writeJson(CAMPAIGN, c);
}

function parsePath(p) {
  if (!p) fail('path is required (example: world.location)');
  return p.split('.').filter((s) => s.length > 0);
}

function getPath(obj, parts) {
  let cur = obj;
  for (const key of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[key];
  }
  return cur;
}

function setPath(obj, parts, value) {
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const nextKey = parts[i + 1];
    if (cur[key] === null || typeof cur[key] !== 'object') {
      cur[key] = /^\d+$/.test(nextKey) ? [] : {};
    }
    cur = cur[key];
  }
  const last = parts[parts.length - 1];
  const old = cur[last];
  cur[last] = value;
  return old;
}

function parseValue(raw) {
  if (raw === undefined) fail('value is required');
  try {
    return JSON.parse(raw);
  } catch {
    // The shell may strip inner quotes: [nature,perception] -> array of strings.
    const s = raw.trim();
    if (s.startsWith('[') && s.endsWith(']')) {
      const inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''));
    }
    return raw;
  }
}

function fmt(value) {
  return JSON.stringify(value);
}

function timestamp() {
  return new Date().toISOString();
}

function clock() {
  return new Date().toTimeString().slice(0, 5);
}

function slugify(s) {
  const slug = String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'untitled';
}

function campaignRel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function readChar(id) {
  if (!id) fail('character id is required');
  const clean = slugify(id);
  const file = path.join(CHARACTERS, `${clean}.json`);
  if (!fs.existsSync(file)) fail(`character not found: ${clean} (try: node tools/save.mjs char list)`);
  return { file, char: readJson(file, `character ${clean}`) };
}

function writeChar(file, char) {
  char.updatedAt = timestamp();
  writeJson(file, char);
}

function proficiencyBonus(level) {
  return 2 + Math.floor((Math.max(1, Math.min(20, Number(level))) - 1) / 4);
}

function abilityMod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

function newCharacter(id, opts) {
  const level = Number(opts.level || 1);
  if (!Number.isInteger(level) || level < 1 || level > 20) fail('--level must be 1..20');
  if (!opts.name) fail('--name is required');
  if (!opts.race) fail('--race is required');
  if (!opts["class"]) fail('--class is required');

  const hitDice = { barbarian: 12, fighter: 10, paladin: 10, ranger: 10, bard: 8, cleric: 8, druid: 8, monk: 8, rogue: 8, warlock: 8, sorcerer: 6, wizard: 6 };
  const die = hitDice[String(opts["class"]).toLowerCase()] || 8;
  const hp = die + abilityMod(10) + (level - 1) * (Math.floor(die / 2) + 1 + abilityMod(10));

  return {
    id: slugify(id),
    name: opts.name,
    race: opts.race,
    class: opts["class"],
    subclass: '',
    level,
    background: '',
    alignment: '',
    player: '',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    proficiency: {
      bonus: proficiencyBonus(level),
      saves: [],
      skills: [],
      expertise: [],
      tools: [],
      languages: ['Common'],
    },
    combat: {
      ac: 10,
      initiative: 0,
      speed: 30,
      hp: { current: hp, max: hp, temp: 0 },
      hitDice: { total: `${level}d${die}`, remaining: level },
      deathSaves: { successes: 0, failures: 0 },
      conditions: [],
      exhaustion: 0,
    },
    attacks: [],
    equipment: [],
    features: [],
    spells: { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    xp: 0,
    inspiration: false,
    personality: { traits: '', ideals: '', bonds: '', flaws: '' },
    notes: '',
    createdAt: timestamp(),
    updatedAt: timestamp(),
  };
}

function cmdInit() {
  ensureDirs();
  if (!fs.existsSync(CAMPAIGN)) {
    writeJson(CAMPAIGN, DEFAULT_CAMPAIGN);
    console.log('created saves/campaign.json');
  } else {
    console.log('campaign already exists — left untouched');
  }
  const sessionFile = path.join(ROOT, DEFAULT_CAMPAIGN.session.log);
  if (!fs.existsSync(sessionFile)) {
    fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
    fs.writeFileSync(sessionFile, `# Session 1 — ${DEFAULT_CAMPAIGN.session.title}\n\n`, 'utf8');
    console.log(`created ${campaignRel(sessionFile)}`);
  }
  if (!fs.existsSync(ROLLS)) {
    fs.writeFileSync(ROLLS, '', 'utf8');
  }
  console.log('ready.');
}

function cmdShow() {
  const c = loadCampaign();
  console.log(JSON.stringify(c, null, 2));
}

function cmdGet(parts) {
  const c = loadCampaign();
  const value = getPath(c, parts);
  if (value === undefined) fail(`no value at ${parts.join('.')}`);
  console.log(JSON.stringify(value, null, 2));
}

function cmdSet(parts, raw, file) {
  const c = loadCampaign();
  const value = file ? readJson(file, 'value file') : parseValue(raw);
  const old = setPath(c, parts, value);
  saveCampaign(c);
  console.log(`${parts.join('.')}: ${fmt(old)} → ${fmt(value)}`);
}

function cmdUnset(parts) {
  const c = loadCampaign();
  const parent = getPath(c, parts.slice(0, -1));
  if (!parent || typeof parent !== 'object') fail(`no container at ${parts.slice(0, -1).join('.')}`);
  const key = parts[parts.length - 1];
  if (!(key in parent)) fail(`no value at ${parts.join('.')}`);
  delete parent[key];
  saveCampaign(c);
  console.log(`removed ${parts.join('.')}`);
}

function cmdLog(text) {
  if (!text) fail('log text is required');
  const c = loadCampaign();
  const rel = c.session.log || `sessions/${String(c.session.number).padStart(3, '0')}-session.md`;
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, `# Session ${c.session.number} — ${c.session.title}\n\n`, 'utf8');
  fs.appendFileSync(file, `- **${clock()}** ${text}\n`, 'utf8');
  c.campaign.lastPlayed = timestamp();
  saveCampaign(c);
  console.log(`logged to ${rel}`);
}

function cmdNewSession(title) {
  if (!title) fail('session title is required');
  const c = loadCampaign();
  c.session.number = Number(c.session.number || 0) + 1;
  c.session.title = title;
  c.session.log = `sessions/${String(c.session.number).padStart(3, '0')}-${slugify(title)}.md`;
  const file = path.join(ROOT, c.session.log);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, `# Session ${c.session.number} — ${title}\n\n`, 'utf8');
  }
  saveCampaign(c);
  console.log(`started session ${c.session.number}: ${c.session.log}`);
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) copyRecursive(path.join(src, entry), path.join(dest, entry));
  } else {
    fs.copyFileSync(src, dest);
  }
}

function cmdBackup(label) {
  const c = loadCampaign();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const dir = path.join(BACKUPS, `${stamp}${label ? '-' + slugify(label) : ''}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(CAMPAIGN, path.join(dir, 'campaign.json'));
  copyRecursive(CHARACTERS, path.join(dir, 'characters'));
  if (fs.existsSync(ROLLS)) fs.copyFileSync(ROLLS, path.join(dir, 'rolls.jsonl'));
  console.log(`backup written to ${campaignRel(dir)}`);
}

function cmdValidate() {
  const c = loadCampaign();
  const problems = [];
  for (const key of ['campaign', 'session', 'world']) {
    if (!c[key] || typeof c[key] !== 'object') problems.push(`missing object: ${key}`);
  }
  if (!Array.isArray(c.party)) problems.push('party must be an array');
  if (!Array.isArray(c.quests)) problems.push('quests must be an array');
  if (!Array.isArray(c.npcs)) problems.push('npcs must be an array');
  if (!c.flags || typeof c.flags !== 'object') problems.push('flags must be an object');
  if (!c.clocks || typeof c.clocks !== 'object') problems.push('clocks must be an object');

  const list = fs.existsSync(CHARACTERS) ? fs.readdirSync(CHARACTERS).filter((f) => f.endsWith('.json') && !f.startsWith('_')) : [];
  for (const id of c.party) {
    if (!list.includes(`${id}.json`)) problems.push(`party member has no sheet: ${id}`);
  }
  for (const f of list) {
    try {
      const ch = JSON.parse(fs.readFileSync(path.join(CHARACTERS, f), 'utf8'));
      for (const key of ['name', 'class', 'level']) if (ch[key] === undefined) problems.push(`${f}: missing ${key}`);
      if (ch.combat?.hp && ch.combat.hp.current > ch.combat.hp.max) problems.push(`${f}: hp above max`);
    } catch (e) {
      problems.push(`${f}: invalid JSON (${e.message})`);
    }
  }

  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  console.log(`✓ campaign valid — ${list.length} character sheet(s), session ${c.session.number}`);
}

function cmdChar(args) {
  const sub = args[0];
  if (!sub || sub === 'list') {
    ensureDirs();
    const files = fs.readdirSync(CHARACTERS).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
    if (files.length === 0) {
      console.log('no characters yet');
      return;
    }
    for (const f of files) {
      const ch = JSON.parse(fs.readFileSync(path.join(CHARACTERS, f), 'utf8'));
      console.log(`${ch.id}\t${ch.name}\t${ch.race} ${ch.class} ${ch.level}\tHP ${ch.combat.hp.current}/${ch.combat.hp.max}\tAC ${ch.combat.ac}`);
    }
    return;
  }

  if (sub === 'new') {
    const id = args[1];
    if (!id) fail('character id is required (example: char new kael --name "Kael" ...)');
    const opts = {};
    for (let i = 2; i < args.length; i++) {
      const key = args[i];
      if (!key.startsWith('--')) fail(`unexpected argument "${key}"`);
      opts[key.slice(2)] = args[++i];
    }
    const file = path.join(CHARACTERS, `${slugify(id)}.json`);
    if (fs.existsSync(file)) fail(`character already exists: ${slugify(id)}`);
    const ch = newCharacter(id, opts);
    writeChar(file, ch);
    const c = loadCampaign();
    if (!c.party.includes(ch.id)) c.party.push(ch.id);
    saveCampaign(c);
    console.log(`created ${campaignRel(file)} — ${ch.name}, ${ch.race} ${ch.class} ${ch.level}, HP ${ch.combat.hp.max}, AC ${ch.combat.ac}`);
    console.log('next: fill abilities, skills, attacks, equipment with: node tools/save.mjs char set <id> <path> <value>');
    return;
  }

  if (sub === 'show') {
    const { char } = readChar(args[1]);
    console.log(JSON.stringify(char, null, 2));
    return;
  }

  if (sub === 'get') {
    const { char } = readChar(args[1]);
    const value = getPath(char, parsePath(args[2]));
    if (value === undefined) fail(`no value at ${args[2]}`);
    console.log(JSON.stringify(value, null, 2));
    return;
  }

  if (sub === 'set') {
    const { file, char } = readChar(args[1]);
    const parts = parsePath(args[2]);
    const fromFile = args[3] === '--file' ? args[4] : null;
    if (args[3] === '--file' && !fromFile) fail('--file needs a path');
    const value = fromFile ? readJson(fromFile, 'value file') : parseValue(args[3]);
    const old = setPath(char, parts, value);
    if (parts.length === 1 && parts[0] === 'level') {
      char.proficiency.bonus = proficiencyBonus(value);
    }
    if (parts.length === 2 && parts[0] === 'abilities' && parts[1] === 'dex') {
      char.combat.initiative = abilityMod(value);
    }
    writeChar(file, char);
    console.log(`${char.id}.${parts.join('.')}: ${fmt(old)} → ${fmt(value)}`);
    return;
  }

  if (sub === 'hp' || sub === 'damage' || sub === 'heal') {
    const { file, char } = readChar(args[1]);
    const n = Number(args[2]);
    if (!Number.isFinite(n)) fail('amount must be a number');
    const hp = char.combat.hp;
    let before = hp.current;
    if (sub === 'hp') {
      hp.current = Math.max(0, Math.min(hp.max, hp.current + n));
    } else if (sub === 'damage') {
      if (n < 0) fail('damage amount must be positive');
      let remaining = n;
      if (hp.temp > 0) {
        const absorbed = Math.min(hp.temp, remaining);
        hp.temp -= absorbed;
        remaining -= absorbed;
      }
      hp.current = Math.max(0, hp.current - remaining);
    } else {
      if (n < 0) fail('heal amount must be positive');
      hp.current = Math.min(hp.max, hp.current + n);
    }
    writeChar(file, char);
    const delta = hp.current - before;
    console.log(`${char.name}: HP ${before} → ${hp.current}/${hp.max}${hp.temp ? ` (temp ${hp.temp})` : ''} [${delta >= 0 ? '+' : ''}${delta}]`);
    if (hp.current === 0) console.log('⚠ at 0 HP — unconscious, rolling death saves at the start of each turn');
    return;
  }

  if (sub === 'xp') {
    const { file, char } = readChar(args[1]);
    const n = Number(args[2]);
    if (!Number.isFinite(n) || n < 0) fail('xp amount must be a positive number');
    char.xp = Number(char.xp || 0) + n;
    writeChar(file, char);
    const next = XP_THRESHOLDS.findIndex((t) => t > char.xp);
    console.log(`${char.name}: +${n} XP → ${char.xp} total`);
    if (next > 0 && char.level < next + 1) {
      console.log(`level ${next + 1} threshold is ${XP_THRESHOLDS[next]} XP — level-up pending DM approval`);
    }
    return;
  }

  if (sub === 'delete') {
    const { file, char } = readChar(args[1]);
    const c = loadCampaign();
    fs.rmSync(file);
    c.party = c.party.filter((id) => id !== char.id);
    saveCampaign(c);
    console.log(`deleted ${char.id}`);
    return;
  }

  if (sub === 'export') {
    const { char } = readChar(args[1]);
    const out = args[2]
      ? path.resolve(args[2])
      : path.join(SAVES, 'exports', `${char.id}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(char, null, 2) + '\n', 'utf8');
    console.log(`exported ${char.id} to ${campaignRel(out)}`);
    return;
  }

  if (sub === 'import') {
    const src = args[1];
    if (!src) fail('path to character JSON is required');
    const data = readJson(path.resolve(src), 'character file');
    const id = slugify(args[2] || data.id || data.name || 'imported');
    const file = path.join(CHARACTERS, `${id}.json`);
    if (fs.existsSync(file) && !args.includes('--force')) {
      fail(`character already exists: ${id} (pass --force to overwrite)`);
    }
    data.id = id;
    data.updatedAt = timestamp();
    writeJson(file, data);
    const c = loadCampaign();
    if (!c.party.includes(id)) c.party.push(id);
    saveCampaign(c);
    console.log(`imported ${id} — ${data.name || '?'} ${data.class || ''} ${data.level || ''}`.trim());
    return;
  }

  fail(`unknown char command: ${sub}`);
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      if (i + 1 >= args.length) fail(`${args[i]} needs a value`);
      flags[key] = args[++i];
    } else {
      positional.push(args[i]);
    }
  }
  return { positional, flags };
}

function cmdQuest(args) {
  const sub = args[0];
  const c = loadCampaign();
  if (sub === 'list' || !sub) {
    if (!c.quests.length) {
      console.log('no quests');
      return;
    }
    for (const q of c.quests) {
      console.log(`[${q.status}] ${q.id} — ${q.title}${q.objective ? `: ${q.objective}` : ''}`);
    }
    return;
  }
  if (sub === 'add') {
    const { positional, flags } = parseFlags(args.slice(1));
    const title = positional.join(' ');
    if (!title) fail('quest title is required');
    const id = slugify(flags.id || title);
    if (c.quests.some((q) => q.id === id)) fail(`quest already exists: ${id}`);
    c.quests.push({
      id,
      title,
      status: flags.status || 'active',
      objective: flags.objective || '',
      reward: flags.reward || '',
      notes: flags.notes || '',
      createdAt: timestamp(),
    });
    saveCampaign(c);
    console.log(`quest added: ${id} — ${title}`);
    return;
  }
  if (sub === 'done' || sub === 'fail' || sub === 'status') {
    const id = slugify(args[1] || '');
    const q = c.quests.find((x) => x.id === id);
    if (!q) fail(`quest not found: ${id}`);
    q.status = sub === 'done' ? 'completed' : sub === 'fail' ? 'failed' : (args[2] || 'active');
    saveCampaign(c);
    console.log(`quest ${q.id}: ${q.status}`);
    return;
  }
  if (sub === 'delete') {
    const id = slugify(args[1] || '');
    const before = c.quests.length;
    c.quests = c.quests.filter((x) => x.id !== id);
    if (c.quests.length === before) fail(`quest not found: ${id}`);
    saveCampaign(c);
    console.log(`quest deleted: ${id}`);
    return;
  }
  fail(`unknown quest command: ${sub}`);
}

function cmdNpc(args) {
  const sub = args[0];
  const c = loadCampaign();
  if (sub === 'list' || !sub) {
    if (!c.npcs.length) {
      console.log('no NPCs tracked');
      return;
    }
    for (const n of c.npcs) {
      console.log(`${n.id}\t${n.name}\t${n.attitude || 'neutral'}\t${n.location || ''}`);
    }
    return;
  }
  if (sub === 'add' || sub === 'set') {
    const { positional, flags } = parseFlags(args.slice(1));
    const id = slugify(positional[0] || flags.id || '');
    if (!id) fail('NPC id is required');
    let npc = c.npcs.find((n) => n.id === id);
    if (sub === 'add' && npc) fail(`NPC already exists: ${id}`);
    if (!npc) {
      npc = { id, name: flags.name || id, attitude: 'neutral', location: '', notes: '' };
      c.npcs.push(npc);
    }
    for (const key of ['name', 'attitude', 'location', 'notes']) {
      if (flags[key] !== undefined) npc[key] = flags[key];
    }
    saveCampaign(c);
    console.log(`NPC ${sub === 'add' ? 'added' : 'updated'}: ${npc.id} — ${npc.name} (${npc.attitude})`);
    return;
  }
  if (sub === 'delete') {
    const id = slugify(args[1] || '');
    const before = c.npcs.length;
    c.npcs = c.npcs.filter((n) => n.id !== id);
    if (c.npcs.length === before) fail(`NPC not found: ${id}`);
    saveCampaign(c);
    console.log(`NPC deleted: ${id}`);
    return;
  }
  fail(`unknown npc command: ${sub}`);
}

function cmdClock(args) {
  const sub = args[0];
  const c = loadCampaign();
  if (sub === 'show' || !sub) {
    console.log(JSON.stringify(c.clocks, null, 2));
    return;
  }
  if (sub === 'set') {
    const { positional, flags } = parseFlags(args.slice(1));
    const name = positional[0];
    if (!name) fail('clock name is required');
    const value = Number(positional[1]);
    if (!Number.isFinite(value)) fail('clock value must be a number');
    const max = flags.max !== undefined ? Number(flags.max) : (c.clocks[name]?.max ?? 6);
    if (!Number.isFinite(max) || max < 1) fail('clock max must be a positive number');
    const clock = c.clocks[name] || { value: 0, max, label: name };
    clock.value = Math.max(0, Math.min(max, value));
    clock.max = max;
    if (flags.label) clock.label = flags.label;
    c.clocks[name] = clock;
    saveCampaign(c);
    console.log(`clock ${name}: ${clock.value}/${clock.max}${clock.label ? ` — ${clock.label}` : ''}`);
    return;
  }
  fail(`unknown clock command: ${sub}`);
}

function dispatch(cmd, args) {
  switch (cmd) {
    case 'init':
      return cmdInit();
    case 'show':
      return cmdShow();
    case 'get':
      return cmdGet(parsePath(args[0]));
    case 'set': {
      const fromFile = args[1] === '--file' ? args[2] : null;
      if (args[1] === '--file' && !fromFile) fail('--file needs a path');
      return cmdSet(parsePath(args[0]), fromFile ? null : args[1], fromFile);
    }
    case 'unset':
      return cmdUnset(parsePath(args[0]));
    case 'log':
      return cmdLog(args.join(' '));
    case 'new-session':
      return cmdNewSession(args.join(' '));
    case 'backup':
      return cmdBackup(args.join(' '));
    case 'validate':
      return cmdValidate();
    case 'quest':
      return cmdQuest(args);
    case 'npc':
      return cmdNpc(args);
    case 'clock':
      return cmdClock(args);
    case 'char':
      return cmdChar(args);
    case undefined:
    case 'help':
    case '--help':
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n/, ''));
      return;
    default:
      fail(`unknown command "${cmd}" (try: node tools/save.mjs help)`);
  }
}

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const mutating = new Set(['init', 'set', 'unset', 'log', 'new-session', 'backup', 'quest', 'npc', 'clock', 'char']);
  if (mutating.has(cmd)) return withLock(() => dispatch(cmd, args));
  return dispatch(cmd, args);
}

try {
  main();
} catch (e) {
  console.error(`save: ${e.message}`);
  process.exitCode = 1;
}
