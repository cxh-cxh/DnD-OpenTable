import vm from 'node:vm';
import { readCore } from '../../tools/bundles.mjs';
import { readWebModules } from '../../tools/web-modules.mjs';
import { createCoreSandbox } from './core-harness.mjs';

/**
 * Load core + every top-level browser module in manifest order in one vm context.
 * Throws when a module's declared DnD.* dependency or contract key is missing.
 */
export function loadWebModules(extra = {}) {
  const context = vm.createContext(createCoreSandbox(extra));
  vm.runInContext(readCore(), context, { filename: 'core' });

  for (const mod of readWebModules()) {
    for (const key of mod.requires) {
      if (context.DnD[key] === undefined) {
        throw new Error(`${mod.file} requires DnD.${key} before load`);
      }
    }
    vm.runInContext(mod.source, context, { filename: mod.file });
    for (const key of mod.contract) {
      if (context.DnD[key] === undefined) {
        throw new Error(`${mod.file} did not define DnD.${key}`);
      }
    }
  }

  return context;
}
