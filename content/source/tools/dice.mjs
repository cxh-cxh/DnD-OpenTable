#!/usr/bin/env node
/**
 * dice.mjs — cryptographically random dice roller + audit log.
 *
 * Usage:
 *   node tools/dice.mjs "1d20+5" --reason "Stealth check"
 *   node tools/dice.mjs "1d20+5" --adv --reason "Attack with advantage"
 *   node tools/dice.mjs "2d6+3" --reason "Longsword damage"
 *   node tools/dice.mjs "4d6dl1" --reason "Roll stats"
 *   node tools/dice.mjs "1d8+1d6+3" --count 3 --json
 *
 * Notation:
 *   NdS        N dice with S sides       (d20 == 1d20)
 *   +N / -N    flat modifier
 *   khN / klN  keep highest / lowest N   (4d6kh3, 4d6dl1 == keep highest 3)
 *
 * Flags:
 *   --adv | --advantage      roll 2d20, keep highest (one d20 term only)
 *   --dis | --disadvantage   roll 2d20, keep lowest  (one d20 term only)
 *   --reason "..."           what the roll is for (written to the log)
 *   --count N                repeat the whole expression N times (default 1)
 *   --json                   machine-readable output
 *
 * Every roll is appended to saves/rolls.jsonl. Never roll dice without this tool.
 */

import { randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG_FILE = path.join(ROOT, 'saves', 'rolls.jsonl');

const MAX_TERMS = 20;
const MAX_DICE = 100;
const MAX_SIDES = 1000;

function fail(msg) {
  console.error(`dice: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { expr: null, adv: false, dis: false, reason: '', count: 1, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--adv' || a === '--advantage') opts.adv = true;
    else if (a === '--dis' || a === '--disadvantage') opts.dis = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--reason') {
      if (i + 1 >= argv.length) fail('--reason needs a value');
      opts.reason = argv[++i];
    } else if (a === '--count') {
      if (i + 1 >= argv.length) fail('--count needs a number');
      opts.count = Number(argv[++i]);
    } else if (a.startsWith('-') && /^-\d+$/.test(a)) {
      fail(`unexpected "${a}" — put modifiers inside the quoted expression, e.g. "1d20-2"`);
    } else if (a.startsWith('--')) {
      fail(`unknown flag ${a}`);
    } else if (opts.expr === null) {
      opts.expr = a;
    } else {
      fail(`unexpected argument "${a}" (quote the whole dice expression)`);
    }
  }
  if (opts.expr === null) opts.expr = '1d20';
  if (opts.adv && opts.dis) fail('cannot use --adv and --dis together');
  if (!Number.isInteger(opts.count) || opts.count < 1 || opts.count > 20) {
    fail('--count must be an integer between 1 and 20');
  }
  return opts;
}

/** Split "2d6+3-1d4" into signed terms while keeping dice groups intact. */
function parseExpression(expr) {
  const cleaned = expr.replace(/\s+/g, '').toLowerCase();
  if (!/^[0-9d+\-kh l]+$/.test(cleaned)) fail(`invalid characters in "${expr}"`);
  const terms = [];
  let i = 0;
  let sign = 1;
  let expectTerm = true;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (ch === '+' || ch === '-') {
      sign = ch === '-' ? -1 : 1;
      i++;
      expectTerm = true;
      continue;
    }
    if (!expectTerm) fail(`missing + or - before "${cleaned.slice(i)}"`);
    const rest = cleaned.slice(i);
    // flat number
    const flat = /^(\d+)(?=$|[+-])/.exec(rest);
    if (flat) {
      terms.push({ kind: 'flat', sign, value: Number(flat[1]) });
      i += flat[1].length;
      expectTerm = false;
      continue;
    }
    // dice term: [N]dS[khN|klN|dhN|dlN]
    const dice = /^(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?(?=$|[+-])/.exec(rest);
    if (!dice) fail(`cannot parse "${expr}" near "${rest}"`);
    const count = dice[1] === '' ? 1 : Number(dice[1]);
    const sides = Number(dice[2]);
    let keep = null;
    if (dice[3]) {
      const mode = dice[3];
      const n = Number(dice[4]);
      if (n < 1 || n > count) fail(`keep/drop count out of range in "${rest}"`);
      // dlN (drop lowest N) == keep highest count-N; dhN (drop highest N) == keep lowest count-N
      keep = mode === 'kh' ? { mode: 'kh', n }
        : mode === 'kl' ? { mode: 'kl', n }
        : mode === 'dl' ? { mode: 'kh', n: count - n }
        : { mode: 'kl', n: count - n };
      if (keep.n < 1) fail(`cannot drop every die in "${rest}"`);
    }
    if (count < 1 || count > MAX_DICE) fail(`dice count must be 1..${MAX_DICE}`);
    if (sides < 2 || sides > MAX_SIDES) fail(`die sides must be 2..${MAX_SIDES}`);
    terms.push({ kind: 'dice', sign, count, sides, keep });
    i += dice[0].length;
    expectTerm = false;
  }

  if (terms.length === 0) fail('empty dice expression');
  if (terms.length > MAX_TERMS) fail(`too many terms (max ${MAX_TERMS})`);

  for (const t of terms) {
    if (t.kind === 'dice' && t.keep) {
      const idx = terms.indexOf(t);
      const next = terms[idx + 1];
      if (next && next.kind === 'dice') fail('kh/kl is only supported on the last dice group of a term');
    }
  }
  return terms;
}

function rollDie(sides) {
  // randomInt is inclusive-exclusive and rejection-sampled: unbiased.
  return randomInt(1, sides + 1);
}

function rollOnce(terms, mode) {
  const d20Terms = terms.filter((t) => t.kind === 'dice' && t.sides === 20 && t.count === 1 && !t.keep);
  if (mode && d20Terms.length !== 1) {
    fail('advantage/disadvantage requires exactly one d20 term');
  }

  const parts = [];
  let total = 0;
  let nat20 = false;
  let nat1 = false;

  for (const term of terms) {
    if (term.kind === 'flat') {
      total += term.sign * term.value;
      parts.push({ kind: 'flat', sign: term.sign, value: term.value });
      continue;
    }

    const isSingleD20 = term.sides === 20 && term.count === 1 && !term.keep;
    let rolls;
    if (mode && isSingleD20) {
      rolls = [rollDie(20), rollDie(20)];
    } else {
      rolls = Array.from({ length: term.count }, () => rollDie(term.sides));
    }

    let kept;
    if (term.keep) {
      const sorted = [...rolls].sort((a, b) => a - b);
      kept = term.keep.mode === 'kh' ? sorted.slice(-term.keep.n) : sorted.slice(0, term.keep.n);
    } else if (mode && isSingleD20) {
      kept = [mode === 'advantage' ? Math.max(...rolls) : Math.min(...rolls)];
    } else {
      kept = rolls;
    }

    if (isSingleD20) {
      if (kept[0] === 20) nat20 = true;
      if (kept[0] === 1) nat1 = true;
    }

    const subtotal = kept.reduce((a, b) => a + b, 0);
    total += term.sign * subtotal;
    parts.push({
      kind: 'dice',
      sign: term.sign,
      count: term.count,
      sides: term.sides,
      keep: term.keep,
      rolls,
      kept,
      subtotal,
    });
  }

  return { parts, total, nat20, nat1 };
}

function formatPart(p) {
  if (p.kind === 'flat') return `${p.sign < 0 ? '-' : '+'}${p.value}`;
  const label = `${p.count}d${p.sides}`;
  const rolls = p.rolls.length > 1 ? `[${p.rolls.join(', ')}]` : `${p.rolls[0]}`;
  let body;
  if (p.keep) {
    body = `${label} ${rolls} keep ${p.keep.mode === 'kh' ? 'highest' : 'lowest'} ${p.keep.n} → ${p.kept.join('+')}`;
  } else {
    body = `${label} ${rolls}`;
  }
  const sign = p.sign < 0 ? '-' : '';
  return `${sign}${body} (= ${p.subtotal})`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const terms = parseExpression(opts.expr);
  const mode = opts.adv ? 'advantage' : opts.dis ? 'disadvantage' : null;

  const results = Array.from({ length: opts.count }, () => rollOnce(terms, mode));
  const ts = new Date().toISOString();

  const record = {
    id: randomUUID(),
    ts,
    expression: opts.expr,
    reason: opts.reason || null,
    mode,
    count: opts.count,
    results: results.map((r) => ({
      parts: r.parts,
      total: r.total,
      nat20: r.nat20,
      nat1: r.nat1,
    })),
  };

  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  fs.appendFileSync(LOG_FILE, JSON.stringify(record) + '\n', 'utf8');

  if (opts.json) {
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  const header = `🎲 ${opts.reason ? opts.reason + ' — ' : ''}${opts.expr}${mode ? ` (${mode})` : ''}`;
  console.log(header);
  for (const r of results) {
    const detail = r.parts.map(formatPart).join(' ');
    const tags = [r.nat20 ? 'NAT 20' : null, r.nat1 ? 'NAT 1' : null].filter(Boolean).join(' ');
    console.log(`   ${detail}  ⇒  ${r.total}${tags ? '  ✦ ' + tags : ''}`);
  }
  console.log(`   logged: saves/rolls.jsonl`);
}

main();
