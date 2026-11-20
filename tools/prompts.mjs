/**
 * tools/prompts.mjs — read external prompt templates and inject them into core.
 *
 * Prompt files are plain UTF-8 Markdown. They are source, not runtime assets:
 * tools/bundles.mjs injects them as JavaScript string literals before the core
 * bundle is built or loaded by tests. `readPrompts()` normalizes line endings
 * and removes exactly one trailing newline, so `DM_PROTOCOL` keeps its exact
 * runtime bytes across platforms.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROMPTS_DIR = path.join(ROOT, 'prompts');

export function readPrompts() {
  const prompts = new Map();
  for (const name of fs.readdirSync(PROMPTS_DIR).sort()) {
    if (!name.endsWith('.md') || name.toLowerCase() === 'readme.md' || name.startsWith('_')) continue;
    let text = fs.readFileSync(path.join(PROMPTS_DIR, name), 'utf8');
    text = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    text = text.replace(/\n$/, '');
    const key = name.slice(0, -3).replace(/-/g, '_');
    prompts.set(key, text);
  }
  return prompts;
}

function stringLiteral(text) {
  return JSON.stringify(text)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function injectPrompts(source, prompts) {
  const tokens = new Set([...source.matchAll(/__PROMPT_[A-Z0-9_]+__/g)].map((match) => match[0]));
  let out = source;
  for (const token of tokens) {
    const key = token.slice('__PROMPT_'.length, -2).toLowerCase();
    if (!prompts.has(key)) {
      throw new Error(`prompt placeholder has no markdown file: ${token}`);
    }
    out = out.split(token).join(stringLiteral(prompts.get(key)));
  }
  return out;
}
