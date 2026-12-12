import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();

const CONTENT = {
  files: {
    'players/PLAYER-RULES.md': '# Player Rules\n只输出 SAY/DO/INTENT。',
    'dm/adventure.md': '# Adventure\nADVENTURE_TEXT',
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'dm/orlane-secrets.md': '# Secrets\nSECRET_TRUTH_DO_NOT_LEAK',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/memory/kael.md': '# Memory\nKAEL_KNOWS_THIS',
    'players/memory/other.md': '# Memory\nOTHER_PLAYER_MEMORY'
  }
};

const { sampleGame } = createFixtures(DnD);

test('markdown: escapes HTML and renders tables/formatting', () => {
  const html = DnD.renderMarkdown('# Title\n\n<script>alert(1)</script>\n\n**bold** and `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<table>/);
});

test('markdown: ascii maps render in a preserved monospace block', () => {
  const map = [
    '         B 破败中殿（主拱门）',
    '                 │',
    '   E 水牢 ──石阶──┤        D 礼拜堂',
    '                 └───│              │',
    '                     └────坡道──────┘'
  ].join('\n');
  const html = DnD.renderMarkdown(map);
  assert.match(html, /<pre class="code ascii-art"><code>/);
  assert.match(html, /         B 破败中殿（主拱门）/);
  assert.match(html, /└───│              │/);
  assert.doesNotMatch(html, /<p>/);
});

test('export/import round trip keeps state and characters but strips keys', () => {
  const game = sampleGame();
  game.players.kael.api = {
    providerId: 'prov_test',
    model: 'x',
    apiKey: 'super-secret',
    baseUrl: 'https://example.test',
    extraHeaders: { authorization: 'Bearer super-secret' }
  };
  game.campaignNotes = 'note with super-secret';
  DnD.pushChat(game, { role: 'player', characterId: 'kael', text: 'Hello' });
  DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: 'wait' }, { content: CONTENT });
  DnD.executeWorldTool(game, 'world_event', { text: 'A bell rings.', scope: 'global' }, { content: CONTENT });
  DnD.executeWorldTool(game, 'world_brief', { text: 'A bell rings in the distance.' }, { content: CONTENT });
  const save = DnD.exportSave(game, { secrets: ['super-secret'] });
  assert.equal(save.format, 'dnd-open-save');
  assert.equal(save.game.players.kael.api.providerId, 'prov_test');
  assert.equal(save.game.players.kael.api.model, 'x');
  assert.equal(save.game.players.kael.api.apiKey, undefined);
  assert.equal(save.game.players.kael.api.baseUrl, undefined);
  assert.doesNotMatch(JSON.stringify(save), /super-secret/);
  const imported = DnD.importSave(save);
  assert.equal(imported.title, game.title);
  assert.equal(imported.state.world.currentLocation, game.state.world.currentLocation);
  assert.equal(imported.state.world.minute, 510);
  assert.ok(imported.worldLog.some((entry) => entry.kind === 'tick'));
  assert.ok(imported.worldEvents.some((event) => event.text === 'A bell rings.'));
  assert.match(imported.worldBrief.text, /bell/);
  assert.equal(imported.characters.kael.name, 'Kael');
  assert.ok(imported.chat.some((m) => m.text === 'Hello'));
});

test('export/import: original-compatible export can be re-imported', () => {
  const game = sampleGame();
  const cli = DnD.exportForCli(game);
  assert.equal(cli.format, 'dnd-open-for-cli');
  const imported = DnD.importSave(cli);
  assert.equal(imported.title, game.title);
  assert.equal(imported.characters.kael.name, 'Kael');
  assert.equal(imported.state.world.currentLocation, 'Stonebridge');
});

test('gameToMarkdown includes party, sessions, and transcript', () => {
  const game = sampleGame();
  DnD.pushChat(game, { role: 'player', characterId: 'kael', text: 'I look around.' });
  DnD.pushChat(game, { role: 'dm', text: 'Dust and old stone.' });
  DnD.executeTool(game, 'shop', {
    vendor: 'Dagna Emberhand',
    store: 'Emberhand Smithy',
    items: [{ name: 'Potion of Healing', description: '恢复 2d4+2 HP', price: '50 gp' }]
  }, { content: CONTENT });
  const md = DnD.gameToMarkdown(game);
  assert.match(md, /Kael/);
  assert.match(md, /I look around/);
  assert.match(md, /🛒/);
  assert.match(md, /Session 日志/);
});
