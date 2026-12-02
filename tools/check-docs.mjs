#!/usr/bin/env node
/**
 * tools/check-docs.mjs — keep the developer docs aligned with the source layout.
 *
 *   node tools/check-docs.mjs
 *
 * Checks the current developer docs (the repo root `*.md`, `docs/*.md`,
 * `docs/rules/*.md`, and the slice READMEs):
 *   1. no literal `web/js/core.js` path (that file no longer exists);
 *   2. every local Markdown link/image target resolves on disk
 *      (http(s), mailto and pure `#anchor` links are skipped);
 *   3. web/js/core/README.md mentions every actual `web/js/core/*.js` slice;
 *   4. AGENTS.md stays within the 12 KB context budget;
 *   5. every `docs/rules/*.md` file is linked from AGENTS.md.
 *
 * Historical documents (CHANGELOG.md, docs/superpowers/**) are intentionally not
 * scanned: they describe past layouts and must not be rewritten.
 *
 * Exports checkDocs() -> string[] (errors only, [] means pass).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Developer docs checked for paths and links. */
export const DOCS = [
  'AGENTS.md',
  'README.md',
  'CONTRIBUTING.md',
  'SYNCING.md',
  'docs/ARCHITECTURE.md',
  'web/js/core/README.md',
  'web/js/app/README.md'
];

/** Historical docs describe past layouts; never rewrite them. */
const HISTORICAL = new Set(['CHANGELOG.md']);

const CORE_DIR = path.join(ROOT, 'web', 'js', 'core');
const CORE_README = 'web/js/core/README.md';
const LEGACY_CORE_PATH = 'web/js/core.js';
const RULES_DIR = 'docs/rules';
const AGENTS = 'AGENTS.md';
const AGENTS_MAX_BYTES = 12 * 1024;

/** Every `docs/rules/*.md` rule pack, sorted. */
function ruleDocs() {
  const dir = path.join(ROOT, RULES_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => `${RULES_DIR}/${name}`);
}

/** Current Markdown docs at the repo root and directly in docs/ (not historical). */
function currentDocs() {
  const found = [];
  for (const name of fs.readdirSync(ROOT)) {
    if (name.endsWith('.md') && !HISTORICAL.has(name)) found.push(name);
  }
  const dir = path.join(ROOT, 'docs');
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.md') && !HISTORICAL.has(`docs/${name}`)) found.push(`docs/${name}`);
    }
  }
  return found;
}

/** Resolved local link targets in a Markdown document. */
function linkedFiles(relative, body) {
  const prose = stripCode(body);
  const base = path.dirname(path.join(ROOT, relative));
  const targets = new Set();
  for (const match of prose.matchAll(/!?\[[^\]]*\]\(([^)]*)\)/g)) {
    const target = localTarget(match[1]);
    if (!target) continue;
    const resolved = target.startsWith('/')
      ? path.join(ROOT, target.slice(1))
      : path.resolve(base, target);
    targets.add(path.resolve(resolved));
  }
  return targets;
}

/** Drop fenced code blocks and inline code so examples are not treated as links. */
function stripCode(body) {
  return body
    .replace(/^```[\s\S]*?^```/gm, '')
    .replace(/^~~~[\s\S]*?^~~~/gm, '')
    .replace(/`[^`\n]*`/g, '');
}

/** Normalise a Markdown link target; returns '' for external or anchor-only links. */
function localTarget(raw) {
  let target = String(raw || '').trim();
  if (!target) return '';
  if (target.startsWith('<')) {
    const end = target.indexOf('>');
    target = end === -1 ? target.slice(1) : target.slice(1, end);
  } else {
    target = target.split(/\s+/)[0];
  }
  if (!target) return '';
  if (/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(target)) return '';
  if (target.startsWith('#')) return '';
  target = target.split('#')[0].split('?')[0];
  if (!target) return '';
  try {
    target = decodeURIComponent(target);
  } catch {
    // Keep the raw target when it is not valid percent-encoding.
  }
  return target;
}

function checkStalePaths(relative, body, errors) {
  const lines = body.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (line.includes(LEGACY_CORE_PATH)) {
      errors.push(`${relative}:${index + 1}: references removed path ${LEGACY_CORE_PATH}`);
    }
  });
}

function checkLinks(relative, body, errors) {
  const prose = stripCode(body);
  const file = path.join(ROOT, relative);
  const base = path.dirname(file);
  for (const match of prose.matchAll(/!?\[[^\]]*\]\(([^)]*)\)/g)) {
    const target = localTarget(match[1]);
    if (!target) continue;
    const resolved = target.startsWith('/')
      ? path.join(ROOT, target.slice(1))
      : path.resolve(base, target);
    if (!fs.existsSync(resolved)) {
      errors.push(`${relative}: broken local link "${target}" (${path.relative(ROOT, resolved)})`);
    }
  }
}

function checkCoreReadme(errors) {
  const readme = path.join(ROOT, CORE_README);
  if (!fs.existsSync(CORE_DIR)) {
    errors.push(`web/js/core: slice directory not found`);
    return;
  }
  if (!fs.existsSync(readme)) {
    errors.push(`${CORE_README}: missing (must list every core slice)`);
    return;
  }
  const body = fs.readFileSync(readme, 'utf8');
  const slices = fs.readdirSync(CORE_DIR).filter((name) => name.endsWith('.js')).sort();
  for (const name of slices) {
    if (!body.includes(name)) errors.push(`${CORE_README}: does not mention ${name}`);
  }
}

/** All documentation problems; an empty array means the docs are consistent. */
export function checkDocs() {
  const errors = [];
  const rules = ruleDocs();
  if (!rules.length) errors.push(`${RULES_DIR}: no rule documents found`);

  for (const relative of [...new Set([...DOCS, ...currentDocs(), ...rules])]) {
    const file = path.join(ROOT, relative);
    if (!fs.existsSync(file)) {
      errors.push(`${relative}: missing document`);
      continue;
    }
    const body = fs.readFileSync(file, 'utf8');
    checkStalePaths(relative, body, errors);
    checkLinks(relative, body, errors);
  }

  const agentsFile = path.join(ROOT, AGENTS);
  if (fs.existsSync(agentsFile)) {
    const size = fs.statSync(agentsFile).size;
    if (size > AGENTS_MAX_BYTES) {
      errors.push(`${AGENTS}: ${size} bytes exceeds ${AGENTS_MAX_BYTES} byte budget`);
    }
    const linked = linkedFiles(AGENTS, fs.readFileSync(agentsFile, 'utf8'));
    for (const relative of rules) {
      if (!linked.has(path.resolve(ROOT, relative))) {
        errors.push(`${AGENTS}: does not link ${relative}`);
      }
    }
  }

  checkCoreReadme(errors);
  return errors;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const errors = checkDocs();
  for (const error of errors) console.error(`check-docs: ${error}`);
  if (errors.length) {
    console.error(`check-docs: ${errors.length} problem(s)`);
    process.exit(1);
  }
  console.log('check-docs: ok');
}
