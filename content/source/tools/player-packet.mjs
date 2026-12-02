#!/usr/bin/env node
/**
 * player-packet.mjs — compact, token-efficient character packet for player subagents.
 *
 * Usage:
 *   node tools/player-packet.mjs lyra
 *   node tools/player-packet.mjs lyra --scene players/scene.md
 *   node tools/player-packet.mjs lyra --scene players/scene.md --brief players/lyra-brief.md
 *
 * This reads only saves/characters/<id>.json plus the optional scene/brief files.
 * It never reads dm/ or campaign state. Output is Markdown ready to paste into a subagent prompt.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHARACTERS = path.join(ROOT, 'saves', 'characters');

function fail(msg) {
  console.error(`player-packet: ${msg}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const id = args[0];
if (!id || id.startsWith('--')) {
  fail('usage: node tools/player-packet.mjs <character-id> [--scene file] [--brief file]');
}

let sceneFile = null;
let briefFile = null;
for (let i = 1; i < args.length; i++) {
  if (args[i] === '--scene') {
    sceneFile = args[++i];
    if (!sceneFile) fail('--scene needs a file path');
  } else if (args[i] === '--brief') {
    briefFile = args[++i];
    if (!briefFile) fail('--brief needs a file path');
  } else {
    fail(`unknown argument: ${args[i]}`);
  }
}

const charFile = path.join(CHARACTERS, `${id}.json`);
if (!fs.existsSync(charFile)) fail(`character not found: ${id}`);
const ch = JSON.parse(fs.readFileSync(charFile, 'utf8'));

function mod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

function signed(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function readOptional(file, label) {
  if (!file) return '';
  const p = path.isAbsolute(file) ? file : path.join(ROOT, file);
  if (!fs.existsSync(p)) fail(`${label} not found: ${file}`);
  return fs.readFileSync(p, 'utf8').trim();
}

const prof = Number(ch.proficiency?.bonus ?? 2);
const abil = ch.abilities || {};
const hp = ch.combat?.hp || { current: 0, max: 0, temp: 0 };
const saves = ch.proficiency?.saves || [];
const skills = ch.proficiency?.skills || [];
const expertise = ch.proficiency?.expertise || [];
const conditions = ch.combat?.conditions || [];

function abilityLine() {
  const names = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
  return Object.entries(names)
    .map(([key, label]) => `${label} ${abil[key] ?? 10}(${signed(mod(abil[key] ?? 10))})`)
    .join('  ');
}

function saveLine() {
  if (!saves.length) return 'none';
  return saves.map((s) => `${s.toUpperCase()} ${signed(mod(abil[s] ?? 10) + prof)}`).join(', ');
}

function prettySkill(s) {
  return String(s).replace(/\b\w/g, (c) => c.toUpperCase());
}

function skillLine() {
  if (!skills.length) return 'none';
  return skills.map((s) => {
    const bonus = mod(abil[skillAbility(s)] ?? 10) + prof + (expertise.includes(s) ? prof : 0);
    return `${prettySkill(s)} ${signed(bonus)}`;
  }).join(', ');
}

function skillAbility(skill) {
  const map = {
    athletics: 'str',
    acrobatics: 'dex', 'sleight of hand': 'dex', stealth: 'dex',
    arcana: 'int', history: 'int', investigation: 'int', nature: 'int', religion: 'int',
    'animal handling': 'wis', insight: 'wis', medicine: 'wis', perception: 'wis', survival: 'wis',
    deception: 'cha', intimidation: 'cha', performance: 'cha', persuasion: 'cha'
  };
  return map[String(skill).toLowerCase()] || 'str';
}

function attackLines() {
  const list = ch.attacks || [];
  if (!list.length) return '- none';
  return list.map((a) => `- ${a.name}: ${signed(a.bonus)} to hit, ${a.damage}${a.notes ? ` (${a.notes})` : ''}`).join('\n');
}

function spellLines() {
  const s = ch.spells || {};
  const parts = [];
  if (s.saveDC) parts.push(`Spell save DC ${s.saveDC}`);
  if (s.attackBonus) parts.push(`spell attack ${signed(s.attackBonus)}`);
  if (s.cantrips?.length) parts.push(`Cantrips: ${s.cantrips.join(', ')}`);
  if (s.known?.length) parts.push(`Prepared/Known: ${s.known.join(', ')}`);
  if (s.slots && Object.keys(s.slots).length) {
    parts.push(`Slots: ${Object.entries(s.slots).map(([lvl, n]) => `${lvl}st: ${n}`).join(', ')}`);
  }
  return parts.length ? parts.join(' | ') : 'none';
}

function featureLines() {
  const list = ch.features || [];
  return list.length ? list.map((f) => `- ${f}`).join('\n') : '- none';
}

function gearLine() {
  const list = ch.equipment || [];
  if (!list.length) return 'none';
  const shown = list.slice(0, 10);
  return shown.join(', ') + (list.length > shown.length ? ` (+${list.length - shown.length} more)` : '');
}

const title = `${(ch.name || id).toUpperCase()} — ${ch.race || ''} ${ch.class || ''} ${ch.level || ''}`.trim();
const sub = [ch.subclass, ch.background, ch.alignment].filter(Boolean).join(' | ');

const lines = [];
lines.push(`# ${title}`);
if (sub) lines.push(sub);
lines.push('');
lines.push(`HP ${hp.current}/${hp.max}${hp.temp ? ` (+${hp.temp} temp)` : ''}  AC ${ch.combat?.ac ?? '?'}  Init ${signed(ch.combat?.initiative ?? 0)}  Speed ${ch.combat?.speed ?? 30}  PP ${ch.senses?.passivePerception ?? 10 + mod(abil.wis ?? 10)}  PI ${ch.senses?.passiveInsight ?? 10 + mod(abil.wis ?? 10)}  Prof ${signed(prof)}`);
lines.push(abilityLine());
lines.push(`Saves: ${saveLine()}`);
lines.push(`Skills: ${skillLine()}`);
lines.push('');
lines.push('## Attacks');
lines.push(attackLines());
lines.push('');
lines.push('## Spells');
lines.push(spellLines());
lines.push('');
lines.push('## Features');
lines.push(featureLines());
lines.push('');
lines.push(`## Gear`);
lines.push(gearLine());
lines.push('');
lines.push(`## Conditions`);
lines.push(conditions.length ? conditions.join(', ') : 'none');
lines.push('');
lines.push('## Personality');
const p = ch.personality || {};
lines.push([p.traits, p.ideals, p.bonds, p.flaws].filter(Boolean).join(' / ') || '—');
if (ch.notes) {
  lines.push('');
  lines.push('## Notes');
  lines.push(String(ch.notes).slice(0, 400));
}

const brief = readOptional(briefFile, 'brief');
if (brief) {
  lines.push('');
  lines.push('## Player Brief');
  lines.push(brief);
}

const scene = readOptional(sceneFile, 'scene');
if (scene) {
  lines.push('');
  lines.push('## Current Scene');
  lines.push(scene);
}

console.log(lines.join('\n'));
