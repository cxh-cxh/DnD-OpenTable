/**
 * test/helpers/core-harness.mjs — shared loader for the concatenated core bundle.
 *
 * Every test that runs the core engine should load it through `loadCore()` (or
 * build a custom sandbox with `createCoreSandbox()` and run extra files inside
 * the returned `context`) instead of reading `web/js/core.js` directly. This is
 * the one place that knows where core source lives (slices or legacy single
 * file), so the split never has to touch individual test assertions.
 */

import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { readCore } from '../../tools/bundles.mjs';

/** Base vm sandbox fields, merged with any test-specific extras. */
export function createCoreSandbox(extra = {}) {
  return {
    console,
    crypto: webcrypto,
    structuredClone,
    TextEncoder,
    TextDecoder,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Math,
    Date,
    JSON,
    ...extra
  };
}

/** Load the core bundle in a fresh vm context; returns { DnD, context }. */
export function loadCore(extra = {}) {
  const context = vm.createContext(createCoreSandbox(extra));
  vm.runInContext(readCore(), context, { filename: 'core' });
  return { DnD: context.DnD, context };
}
