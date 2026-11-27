import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readScenarioPackage,
  writeScenarioPackage,
  MAX_SCENARIO_FILE_CHARS
} from '../tools/scenario-package.mjs';
import { LibraryError } from '../tools/library-error.mjs';

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-scenario-package-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function sample(over = {}) {
  return {
    format: 'dnd-open-scenario',
    version: 1,
    id: 'quest',
    title: 'Quest',
    files: {
      'dm/adventure.md': '# Adventure\n\nText.\n',
      'players/notice.md': '# Notice\n'
    },
    ...over
  };
}

test('scenario-package: CJK text near the character limit round-trips', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'quest');
  const body = `# 长文\n\n${'剧'.repeat(100000)}`;
  assert.ok(body.length <= MAX_SCENARIO_FILE_CHARS);
  await writeScenarioPackage(dir, sample({ files: { 'dm/adventure.md': body } }));
  const result = await readScenarioPackage(dir);
  assert.equal(result.scenario.files['dm/adventure.md'].length, body.length);
});

test('scenario-package: invalid metadata still returns readable files when optional', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'quest');
  await writeScenarioPackage(dir, sample());
  fs.writeFileSync(path.join(dir, 'scenario.json'), '{not json');

  const result = await readScenarioPackage(dir, { requireMeta: false });
  assert.equal(result.scenario.files['dm/adventure.md'], '# Adventure\n\nText.\n');
  assert.ok(result.warnings.some((warning) => warning.file === 'scenario.json'));
  await assert.rejects(readScenarioPackage(dir), (err) => err instanceof LibraryError && err.status === 422);
});

test('scenario-package: case-insensitive duplicate paths are rejected', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(
    writeScenarioPackage(path.join(root, 'quest'), sample({
      files: {
        'dm/Adventure.md': '# A\n',
        'dm/adventure.md': '# B\n'
      }
    })),
    (err) => err instanceof LibraryError && err.status === 422
  );
});

test('scenario-package: scenario.json symlinks are rejected', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'quest');
  await writeScenarioPackage(dir, sample());
  const meta = path.join(dir, 'scenario.json');
  fs.rmSync(meta);
  try {
    fs.symlinkSync(path.join(root, 'outside.json'), meta);
  } catch (err) {
    t.skip(`symlinks unavailable: ${err.code || err.message}`);
    return;
  }
  await assert.rejects(readScenarioPackage(dir), (err) => err instanceof LibraryError && err.status === 422);
});
