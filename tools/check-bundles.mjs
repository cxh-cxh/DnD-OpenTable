#!/usr/bin/env node
/**
 * tools/check-bundles.mjs — structural guard for the source slices.
 *
 *   node tools/check-bundles.mjs
 *
 * Checks each slice directory (core and app):
 *   - file name matches ^\d{2}-[a-z0-9-]+\.js$
 *   - file ends with a newline (join('') must not glue statements together)
 *   - size: warn above 600 lines, fail above 1,200 lines
 *   - no top-level function name is declared twice across the slices
 * and checks that the concatenated bundle parses.
 *
 * Duplicate top-level `const` / `let` is already a syntax error and is caught by
 * parseBundle; only function declarations are legal to redeclare, so they get an
 * explicit check here. Duplicate top-level `var` is also legal to redeclare and
 * is intentionally NOT checked (the slices do not use top-level `var`).
 *
 * Exports checkBundles(coreDir?, appDir?) -> string[] (errors only, [] means pass).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_DIR, CORE_DIR, CORE_FILE, countLines, parseBundle, readSlices } from './bundles.mjs';

const SLICE_NAME = /^\d{2}-[a-z0-9-]+\.js$/;
// Matches declarations that follow the shared 2-space IIFE convention. A slice
// that indents differently is simply not scanned here, so keep checkSliceDir()'s
// indentation assumption in sync with web/js/core/README.md.
const TOP_FUNCTION = /^  (?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm;
const WARN_LINES = 600;
const MAX_LINES = 1200;

function checkSliceDir(dir, label, errors, warnings) {
  const names = fs.readdirSync(dir).filter((name) => name.endsWith('.js')).sort();
  const functions = new Map();
  if (!names.length) errors.push(`${label}: no .js slices in ${dir}`);
  for (const name of names) {
    const file = path.join(dir, name);
    if (!SLICE_NAME.test(name)) {
      errors.push(`${label}/${name}: slice name must match ${SLICE_NAME}`);
    }
    const body = fs.readFileSync(file, 'utf8');
    if (!body.endsWith('\n')) {
      errors.push(`${label}/${name}: slice does not end with a newline`);
    }
    for (const match of body.matchAll(TOP_FUNCTION)) {
      const fn = match[1];
      if (functions.has(fn)) {
        errors.push(
          `${label}: duplicate top-level function "${fn}" in ${functions.get(fn)} and ${name}`
        );
      } else {
        functions.set(fn, name);
      }
    }
    const lines = countLines(body);
    if (lines > MAX_LINES) errors.push(`${label}/${name}: ${lines} lines exceeds ${MAX_LINES}`);
    else if (lines > WARN_LINES) warnings.push(`${label}/${name}: ${lines} lines is above ${WARN_LINES}`);
  }
}

/** Returns { errors, warnings } for the given slice directories. */
export function inspectBundles(coreDir = CORE_DIR, appDir = APP_DIR) {
  const errors = [];
  const warnings = [];
  const defaultCore = path.resolve(coreDir) === path.resolve(CORE_DIR);

  if (fs.existsSync(coreDir)) {
    checkSliceDir(coreDir, 'core', errors, warnings);
    try {
      parseBundle(readSlices(coreDir), 'core');
    } catch (e) {
      errors.push(`core: syntax error: ${e.message}`);
    }
  } else if (defaultCore && fs.existsSync(CORE_FILE)) {
    const body = fs.readFileSync(CORE_FILE, 'utf8');
    try {
      parseBundle(body, 'core.js');
    } catch (e) {
      errors.push(`core.js: syntax error: ${e.message}`);
    }
    // Legacy layout: size limits target slices, so the 12k-line file is only
    // reported here. It disappears once web/js/core/ exists.
    warnings.push(`core.js: legacy single file (${countLines(body)} lines), not split into slices yet`);
  } else {
    errors.push(`core: slice directory not found: ${coreDir}`);
  }

  if (fs.existsSync(appDir)) {
    checkSliceDir(appDir, 'app', errors, warnings);
    try {
      parseBundle(readSlices(appDir), 'app');
    } catch (e) {
      errors.push(`app: syntax error: ${e.message}`);
    }
  } else {
    errors.push(`app: slice directory not found: ${appDir}`);
  }

  return { errors, warnings };
}

/** Error list only; an empty array means the bundle structure is valid. */
export function checkBundles(coreDir = CORE_DIR, appDir = APP_DIR) {
  return inspectBundles(coreDir, appDir).errors;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const { errors, warnings } = inspectBundles();
  for (const warning of warnings) console.warn(`check-bundles: warning: ${warning}`);
  for (const error of errors) console.error(`check-bundles: ${error}`);
  if (errors.length) process.exit(1);
  console.log('check-bundles: ok');
}
