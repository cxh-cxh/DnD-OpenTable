/**
 * tools/bundles.mjs — the single entry point for turning source slices into a bundle.
 *
 *   readSlices(dir)        read every *.js slice, sort by numeric filename prefix, concatenate
 *   readCore()             prefer web/js/core/ slices, fall back to the legacy web/js/core.js
 *   readApp()              read web/js/app/ slices
 *   parseBundle(src, name) syntax-check a concatenated bundle with vm.Script
 *
 * build.mjs, tools/import-original.mjs, tools/check-bundles.mjs and the test harness all
 * load source through here so they can never disagree about slice order.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { injectPrompts, readPrompts } from './prompts.mjs';
import { injectRulesets, readRulesets } from './rulesets.mjs';
import { injectWorlds, readWorlds } from './worlds.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const CORE_DIR = path.join(ROOT, 'web', 'js', 'core');
export const CORE_FILE = path.join(ROOT, 'web', 'js', 'core.js');
export const APP_DIR = path.join(ROOT, 'web', 'js', 'app');

/**
 * Concatenate every .js file in `dir` in numeric-prefix order, with no separator.
 * Slices must end with a newline (enforced by tools/check-bundles.mjs) so direct
 * join('') never glues two statements together.
 */
export function readSlices(dir) {
  if (!fs.existsSync(dir)) throw new Error(`bundle: slice directory not found: ${dir}`);
  const names = fs.readdirSync(dir).filter((name) => name.endsWith('.js'));
  if (!names.length) throw new Error(`bundle: no .js slices in ${dir}`);

  const seen = new Map();
  const slices = names.map((name) => {
    const match = /^(\d+)/.exec(name);
    if (!match) throw new Error(`bundle: slice "${name}" has no numeric prefix`);
    const prefix = Number(match[1]);
    if (seen.has(prefix)) {
      throw new Error(`bundle: slices "${seen.get(prefix)}" and "${name}" share prefix ${match[1]}`);
    }
    seen.set(prefix, name);
    return { name, prefix };
  });

  slices.sort((a, b) => a.prefix - b.prefix || a.name.localeCompare(b.name));
  return slices.map((slice) => fs.readFileSync(path.join(dir, slice.name), 'utf8')).join('');
}

/** Core source: slices when web/js/core/ exists, otherwise the legacy single file. */
export function readCore() {
  const prompts = readPrompts();
  const rulesets = readRulesets();
  const worlds = readWorlds();
  if (fs.existsSync(CORE_DIR)) {
    return injectPrompts(injectWorlds(injectRulesets(readSlices(CORE_DIR), rulesets), worlds), prompts);
  }
  if (fs.existsSync(CORE_FILE)) {
    return injectPrompts(injectWorlds(injectRulesets(fs.readFileSync(CORE_FILE, 'utf8'), rulesets), worlds), prompts);
  }
  throw new Error(`bundle: neither ${CORE_DIR} nor ${CORE_FILE} exists`);
}

/** App source: web/js/app/ slices, concatenated into one IIFE body. */
export function readApp() {
  return readSlices(APP_DIR);
}

/**
 * Physical source lines, not counting the final newline.
 * Shared by tools/check-bundles.mjs and test/structure.test.mjs so both agree
 * on the 1,200-line boundary.
 */
export function countLines(body) {
  if (!body) return 0;
  return body.split(/\r?\n/).length - (body.endsWith('\n') ? 1 : 0);
}

/** Parse-only check; throws a SyntaxError for a broken bundle. */
export function parseBundle(source, name = 'bundle') {
  new vm.Script(source, { filename: name });
}
