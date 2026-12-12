import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = path.join(ROOT, 'web', 'js', 'core');

const DM_NAMES = ['roll_dice', 'roll_check', 'get_state', 'set_state', 'log_event', 'tick', 'request_time_skip', 'new_session', 'advance_session', 'backup', 'encyclopedia', 'quest', 'npc', 'thread', 'contact', 'clock', 'character', 'companion', 'travel', 'inventory', 'shop', 'book', 'memory', 'plan', 'read_content', 'search_content', 'list_content', 'set_scene', 'show_handout', 'narrate', 'round', 'ask_players', 'world_index', 'world_lookup', 'world_read', 'world_search', 'world_write', 'world_append', 'world_archive', 'world_restore', 'world_pin', 'world_unpin'];
const WORLD_NAMES = ['world_snapshot', 'read_world_log', 'advance_time', 'time_skip_result', 'set_weather', 'npc_update', 'clock_update', 'flag_update', 'world_event', 'world_brief', 'roll_dice', 'read_content', 'search_content', 'list_content', 'world_index', 'world_lookup', 'world_read', 'world_search', 'world_write', 'world_append'];

const DM_GROUPS = [
  { file: '70-schema-core.js', variable: 'DM_TOOLS_CORE', names: DM_NAMES.slice(0, 11) },
  { file: '71-schema-social.js', variable: 'DM_TOOLS_SOCIAL', names: DM_NAMES.slice(11, 19) },
  { file: '72-schema-campaign.js', variable: 'DM_TOOLS_CAMPAIGN', names: DM_NAMES.slice(19, 24) },
  { file: '73-schema-scene.js', variable: 'DM_TOOLS_SCENE', names: DM_NAMES.slice(24, 32) },
  { file: '74-schema-world.js', variable: 'DM_TOOLS_WORLD', names: DM_NAMES.slice(32) }
];

function slice(name) {
  return fs.readFileSync(path.join(CORE, name), 'utf8');
}

function toolNames(source) {
  return [...source.matchAll(/^\s+name:\s*'([^']+)'/gm)].map((m) => m[1]);
}

test('schema: DM_TOOLS is split into domain slices', () => {
  assert.equal(fs.existsSync(path.join(CORE, '70-schema-dm.js')), false);
  for (const group of DM_GROUPS) {
    assert.ok(fs.existsSync(path.join(CORE, group.file)), `missing ${group.file}`);
    const source = slice(group.file);
    assert.match(source, new RegExp(`const ${group.variable} = \\[`));
    assert.deepEqual(toolNames(source), group.names, `${group.file} tool order`);
  }
});

test('schema: DM_TOOLS order is preserved across slices', () => {
  const names = DM_GROUPS.flatMap((group) => toolNames(slice(group.file)));
  assert.deepEqual(names, DM_NAMES);
  assert.equal(names.length, 42);
});

test('schema: WORLD_TOOLS stays in 75-schema-world-dm2.js', () => {
  const source = slice('75-schema-world-dm2.js');
  assert.match(source, /const WORLD_TOOLS = \[/);
  assert.deepEqual(toolNames(source), WORLD_NAMES);
  assert.equal(toolNames(source).length, 20);
});

test('schema: DM_TOOLS index spreads domains in order', () => {
  const source = slice('76-schema-index.js').replace(/\s+/g, ' ');
  assert.ok(
    source.includes('const DM_TOOLS = [...DM_TOOLS_CORE, ...DM_TOOLS_SOCIAL, ...DM_TOOLS_TRAVEL, ...DM_TOOLS_CAMPAIGN, ...DM_TOOLS_SCENE, ...DM_TOOLS_WORLD];'),
    'DM_TOOLS spread order must be CORE, SOCIAL, TRAVEL, CAMPAIGN, SCENE, WORLD'
  );
});
