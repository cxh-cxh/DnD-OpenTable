import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

function sampleGame() {
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    race: 'Human',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  return DnD.createGame({
    state: DnD.createCampaign({ name: 'Test Campaign', premise: 'A cold marsh mystery.', tone: 'Cold.' }),
    characters: [ch],
    players: { kael: { controller: 'human', enabled: false, api: null } }
  });
}

test('worldfs: new game seeds a public campaign card and dm notes', () => {
  const game = sampleGame();
  assert.equal(game.worldFs.version, 1);
  const card = DnD.worldFileByPath(game, 'world/notes/campaign-card.md');
  assert.ok(card);
  assert.equal(card.kind, 'note');
  assert.equal(card.visibility, 'players');
  assert.equal(card.scope, 'global');
  assert.match(card.body, /Test Campaign/);
  assert.match(card.body, /A cold marsh mystery/);
  const dm = DnD.worldFileByPath(game, 'world/notes/dm.md');
  assert.ok(dm);
  assert.equal(dm.kind, 'note');
  assert.equal(dm.visibility, 'dm');
  assert.equal(dm.scope, 'global');
});

test('worldfs: DM1 and DM2 prompts carry the global worldview block', () => {
  const game = sampleGame();
  const dm1 = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(dm1, /# 全局世界观/);
  assert.match(dm1, /断脊大陆/);
  assert.match(dm1, /剧本与当前战役设定优先/);
  const dm2 = DnD.buildWorldDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(dm2, /# 全局世界观/);
  assert.match(dm2, /断脊大陆/);
  assert.match(dm2, /剧本与当前世界状态优先/);
});

test('worldfs: DM prompts follow the game worldview switch', () => {
  const game = sampleGame();
  game.worldviewId = 'blackmarsh';
  const dm1 = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(dm1, /黑沼|Blackmarsh/);
  assert.doesNotMatch(dm1, /断脊大陆/);
  const dm2 = DnD.buildWorldDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(dm2, /黑沼|Blackmarsh/);
  assert.doesNotMatch(dm2, /断脊大陆/);
});

test('worldfs: migration seeds campaign notes, dm notes and npc files idempotently', () => {
  const raw = sampleGame();
  delete raw.worldFs;
  raw.campaignNotes = 'TABLE_CANON_DO_NOT_LOSE';
  raw.state.dmNotes = 'DM_SECRET_NOTE';
  raw.state.npcs = [{ id: 'misha', name: 'Misha', attitude: 'hostile', location: 'south-gate', notes: 'KNOWS_THE_LIST' }];
  const game = DnD.ensureGame(raw);
  assert.match(DnD.worldFileByPath(game, 'world/notes/campaign.md').body, /TABLE_CANON_DO_NOT_LOSE/);
  assert.match(DnD.worldFileByPath(game, 'world/notes/dm.md').body, /DM_SECRET_NOTE/);
  const npcFile = DnD.worldFileByPath(game, 'world/npcs/misha.md');
  assert.ok(npcFile);
  assert.equal(npcFile.visibility, 'dm');
  assert.match(npcFile.body, /KNOWS_THE_LIST/);
  assert.equal(game.state.npcs[0].file, 'world/npcs/misha.md');

  DnD.worldFileByPath(game, 'world/npcs/misha.md').body = 'EDITED_BY_DM';
  const again = DnD.ensureGame(game);
  assert.equal(DnD.worldFileByPath(again, 'world/npcs/misha.md').body, 'EDITED_BY_DM');
});

test('worldfs: path/kind registry rejects mismatches', () => {
  assert.equal(DnD.worldPathKind('world/npcs/misha.md'), 'npc');
  assert.equal(DnD.worldPathKind('world/quests/find-hour.md'), 'quest');
  assert.equal(DnD.worldPathKind('world/notes/campaign-card.md'), 'note');
  assert.equal(DnD.worldPathKind('world/npcs/../x.md'), '');
  assert.equal(DnD.worldPathKind('dm/adventure.md'), '');
});

test('worldfs: write is patch by default and base_rev blocks stale updates', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, {
    path: 'world/npcs/misha-vorn.md', kind: 'npc', title: 'Misha Vorn',
    summary: '南门守卫', body: '# Misha\n\nLong body', meta: { npcId: 'misha' }
  });
  assert.equal(f.rev, 1);
  const f2 = DnD.worldWrite(game, {
    path: f.path, base_rev: 1, summary: '更新摘要'
  });
  assert.equal(f2.rev, 2);
  assert.equal(f2.body, '# Misha\n\nLong body');
  assert.throws(() => DnD.worldWrite(game, { path: f.path, base_rev: 1, summary: 'stale' }), /conflict|rev/i);
});

test('worldfs: append requires an existing file; archive excludes from index', () => {
  const game = sampleGame();
  assert.throws(() => DnD.worldAppend(game, { path: 'world/lore/missing.md', text: 'x' }), /not found/i);
  const f = DnD.worldWrite(game, { path: 'world/lore/marsh.md', kind: 'lore', title: 'Marsh', summary: 'Wet', body: 'A' });
  const a = DnD.worldAppend(game, { path: f.path, text: 'B', base_rev: 1 });
  assert.equal(a.rev, 2);
  assert.match(a.body, /A\nB/);
  DnD.worldArchive(game, { path: f.path, base_rev: 2, reason: 'superseded' });
  assert.ok(DnD.worldFileByPath(game, f.path).archived);
  const before = DnD.worldCapacity(game);
  DnD.worldRestore(game, { path: f.path, base_rev: 3 });
  assert.equal(DnD.worldFileByPath(game, f.path).archived, false);
  assert.equal(DnD.worldCapacity(game).active, before.active + 1);
});

test('worldfs: npc file summary syncs state.notes but not mechanical fields', () => {
  const game = sampleGame();
  game.state.npcs = [{ id: 'misha', name: 'Misha', attitude: 'neutral', location: 'gate', notes: '' }];
  DnD.worldWrite(game, {
    path: 'world/npcs/misha.md', kind: 'npc', title: 'Misha', summary: 'Guard',
    body: '# Misha', meta: { npcId: 'misha', status: 'alive', attitude: 'hostile' }
  });
  assert.equal(game.state.npcs[0].notes, 'Guard');
  assert.equal(game.state.npcs[0].attitude, 'neutral');
  assert.equal(game.state.npcs[0].status, undefined);
});

test('worldfs: capacity counts active/archived and blocks at total cap', () => {
  const game = sampleGame();
  const files = {};
  for (let i = 0; i < 2000; i++) files[`world/lore/f${i}.md`] = { path: `world/lore/f${i}.md`, archived: false };
  for (let i = 0; i < 3000; i++) files[`world/lore/a${i}.md`] = { path: `world/lore/a${i}.md`, archived: true };
  game.worldFs.files = files;
  const capacity = DnD.worldCapacity(game);
  assert.equal(capacity.active, 2000);
  assert.equal(capacity.archived, 3000);
  assert.equal(capacity.total, 5000);
  assert.equal(capacity.canCreate, false);
});

test('worldfs: event rotation archives the oldest files', () => {
  const game = sampleGame();
  for (let i = 1; i <= 4; i++) {
    DnD.worldWrite(game, {
      path: `world/events/${String(i).padStart(4, '0')}-e.md`,
      kind: 'event', title: `Event ${i}`, summary: `E${i}`, body: `E${i}`
    });
  }
  const archived = DnD.worldRotateKind(game, 'event', 2);
  assert.equal(archived.length, 2);
  assert.equal(DnD.worldCapacity(game).archived, 2);
});

test('worldfs: lookup resolves aliases and search returns snippets', () => {
  const game = sampleGame();
  DnD.worldWrite(game, {
    path: 'world/npcs/misha-vorn.md', kind: 'npc', title: 'Misha Vorn',
    summary: '南门守卫；知道名单被改过', aliases: ['米沙', 'Misha'],
    body: '# Misha Vorn\n\n她看见名单被改过。'
  });
  const hits = DnD.worldLookup(game, { name: '米沙' });
  assert.equal(hits[0].path, 'world/npcs/misha-vorn.md');
  assert.equal(hits[0].match, 'alias');
  const results = DnD.worldSearch(game, { query: '名单' });
  assert.equal(results[0].path, 'world/npcs/misha-vorn.md');
  assert.match(results[0].hits[0].text, /名单/);
});

test('worldfs: read modes and thread scope', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, {
    path: 'world/locations/orlane/south-gate.md', kind: 'location', title: 'South Gate',
    summary: '南门', body: '# South Gate\n\n## Guards\nMisha.'
  });
  const summary = DnD.worldRead(game, { path: f.path, mode: 'summary' });
  assert.match(summary.text, /South Gate/);
  assert.doesNotMatch(summary.text, /Misha\./);
  const outline = DnD.worldRead(game, { path: f.path, mode: 'outline' });
  assert.match(outline.text, /## Guards/);
  const full = DnD.worldRead(game, { path: f.path, mode: 'full', line_count: 2 });
  assert.match(full.text, /# South Gate/);

  DnD.worldWrite(game, { path: 'world/notes/side.md', kind: 'note', title: 'Side', body: 'SIDE_SECRET', scope: 'thread', threadId: 'side' });
  assert.equal(DnD.worldLookup(game, { name: 'Side', threadId: 'main' }).length, 0);
  assert.equal(DnD.worldLookup(game, { name: 'Side', threadId: 'side' }).length, 1);
  assert.throws(() => DnD.worldRead(game, { path: 'world/notes/side.md', threadId: 'main' }), /not found|thread/i);
});

test('worldfs: DM tools are registered and execute', () => {
  const names = DnD.DM_TOOLS.map((t) => t.function.name);
  for (const name of ['world_index','world_lookup','world_read','world_search','world_write','world_append','world_archive','world_restore','world_pin','world_unpin']) {
    assert.ok(names.includes(name), name);
  }
  const game = sampleGame();
  const write = DnD.executeTool(game, 'world_write', {
    path: 'world/lore/marsh.md', kind: 'lore', title: 'Marsh', summary: 'Wet', body: 'Fog.'
  }, { content: {}, threadId: 'main' });
  assert.equal(write.ok, true);
  const read = DnD.executeTool(game, 'world_read', { path: 'world/lore/marsh.md', mode: 'summary' }, { content: {}, threadId: 'main' });
  assert.match(read.result, /Marsh/);
  const index = DnD.executeTool(game, 'world_index', { kind: 'lore' }, { content: {}, threadId: 'main' });
  assert.match(index.result, /world\/lore\/marsh.md/);
});

test('worldfs: DM2 cannot write campaign notes or mutate state', () => {
  const game = sampleGame();
  const blocked = DnD.executeWorldTool(game, 'world_write', {
    path: 'world/notes/campaign.md', kind: 'note', title: 'Campaign', body: 'x'
  }, { content: {} });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /not allowed|forbidden/i);
});

test('worldfs: npc add/set/delete keeps state and file in sync', () => {
  const game = sampleGame();
  const add = DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha Vorn', notes: 'Guard at the south gate.' }, { content: {} });
  assert.equal(add.ok, true);
  const file = DnD.worldFileByPath(game, 'world/npcs/misha.md');
  assert.ok(file);
  assert.equal(game.state.npcs[0].file, file.path);
  assert.equal(file.meta.autoBody, true);

  const set = DnD.executeTool(game, 'npc', { action: 'set', id: 'misha', notes: 'Knows the list was altered.' }, { content: {} });
  assert.equal(set.ok, true);
  assert.equal(DnD.worldFileByPath(game, 'world/npcs/misha.md').summary, 'Knows the list was altered.');
  assert.match(DnD.worldFileByPath(game, 'world/npcs/misha.md').body, /Knows the list/);

  DnD.executeTool(game, 'npc', { action: 'delete', id: 'misha' }, { content: {} });
  assert.ok(DnD.worldFileByPath(game, 'world/npcs/misha.md').archived);
});

test('worldfs: set_scene pins a matching location file only on exact match', () => {
  const game = sampleGame();
  DnD.worldWrite(game, {
    path: 'world/locations/orlane/south-gate.md', kind: 'location', title: 'South Gate',
    summary: 'South gate', aliases: ['南门']
  });
  DnD.executeTool(game, 'set_scene', { location: '南门', region: 'Orlane' }, { content: {} });
  const thread = DnD.activeThread(game);
  assert.ok(game.worldFs.pins[thread.id].includes('world/locations/orlane/south-gate.md'));
});

test('worldfs: world_event and world_brief write files with location metadata', () => {
  const game = sampleGame();
  const ev = DnD.executeWorldTool(game, 'world_event', { text: 'A bell rings.', scope: 'location', location: 'south-gate' }, { content: {} });
  assert.equal(ev.ok, true);
  const eventFile = Object.values(game.worldFs.files).find((f) => f.kind === 'event');
  assert.ok(eventFile);
  assert.equal(eventFile.meta.location, 'south-gate');
  const br = DnD.executeWorldTool(game, 'world_brief', { text: 'The bell is a warning.' }, { content: {} });
  assert.equal(br.ok, true);
  assert.ok(Object.values(game.worldFs.files).find((f) => f.kind === 'brief'));
});

function eventScenarioGame() {
  const game = sampleGame();
  game.scenario = {
    id: 'event-scenario',
    sessionPlan: [{
      id: 's1',
      number: 1,
      title: 'Rain Night',
      keyEvents: [{
        id: 'e1',
        label: 'Gate',
        kind: 'other',
        xp: 25,
        once: true,
        questId: 'q1',
        trigger: 'Session 1；磨坊；Nessa；谈判',
        description: 'FULL_EVENT_DESCRIPTION'
      }]
    }]
  };
  return DnD.ensureGame(game);
}

test('worldfs: scenario key events seed complete event cards', () => {
  const game = eventScenarioGame();
  const path = 'world/events/plan-s1--e1.md';
  const file = DnD.worldFileByPath(game, path);
  assert.ok(file);
  assert.equal(file.kind, 'event');
  assert.equal(file.visibility, 'dm');
  assert.equal(file.createdBy, 'system');
  assert.equal(file.scope, 'global');
  assert.equal(file.title, 'Gate');
  assert.equal(file.summary, 'Session 1；磨坊；Nessa；谈判');
  assert.ok(file.summary.length <= 120);
  assert.match(file.body, /参考节拍，不是必做清单/);
  assert.match(file.body, /FULL_EVENT_DESCRIPTION/);
  assert.equal(file.meta.sessionId, 's1');
  assert.equal(file.meta.eventId, 'e1');
  assert.equal(file.meta.kind, 'other');
  assert.equal(file.meta.questId, 'q1');
  assert.equal(file.meta.once, true);
  assert.equal(file.meta.xp, 25);
  assert.equal(game.scenario.sessionPlan[0].keyEvents[0].description, 'FULL_EVENT_DESCRIPTION');
});

test('worldfs: event card edits are not overwritten and missing cards are recreated', () => {
  let game = eventScenarioGame();
  const path = 'world/events/plan-s1--e1.md';
  DnD.worldFileByPath(game, path).body = 'EDITED_BY_DM';
  game = DnD.ensureGame(game);
  assert.equal(DnD.worldFileByPath(game, path).body, 'EDITED_BY_DM');
  delete game.worldFs.files[path];
  game = DnD.ensureGame(game);
  assert.ok(DnD.worldFileByPath(game, path));
});

test('worldfs: old scenario events without trigger still seed a useful card', () => {
  const game = sampleGame();
  game.scenario = {
    id: 'legacy-scenario',
    sessionPlan: [{
      id: 's2',
      number: 2,
      title: 'A Very Long Session Title That Goes On And On And Should Not Erase The Event Label',
      keyEvents: [{ id: 'e1', label: 'Gate', description: 'LEGACY_DESCRIPTION' }]
    }]
  };
  const loaded = DnD.ensureGame(game);
  const file = DnD.worldFileByPath(loaded, 'world/events/plan-s2--e1.md');
  assert.ok(file);
  assert.match(file.summary, /Session 2；Gate/);
  assert.match(file.summary, /地点\/人物\/起因未注明/);
  assert.ok(file.summary.indexOf('Gate') < file.summary.indexOf('A Very Long Session Title'));
  assert.ok(file.summary.length <= 120);
  assert.match(file.body, /LEGACY_DESCRIPTION/);
});

test('prompts: DM2 gets a world manifest but not DM1 chat/session', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/lore/marsh.md', kind: 'lore', title: 'Marsh', summary: 'Wet', body: 'Fog.' });
  const prompt = DnD.buildWorldDMSystemPrompt({ game, content: { files: { 'dm/screen.md': 'SCREEN_TEXT' } }, settings: {} });
  assert.match(prompt, /# World 文件索引/);
  assert.match(prompt, /world\/lore\/marsh.md/);
  assert.doesNotMatch(prompt, /DM1_CHAT_SENTINEL/);
});

test('prompts: world manifest groups entries by kind', () => {
  const game = sampleGame();
  const write = (pathValue, kind, title, summary) => DnD.worldWrite(game, {
    path: pathValue,
    kind,
    title,
    summary,
    body: `${title} body.`
  });
  write('world/locations/mill.md', 'location', 'Mill', 'A mill by the marsh.');
  write('world/routes/ford.md', 'route', 'Ford', 'A ford across the marsh.');
  write('world/npcs/nessa.md', 'npc', 'Nessa', 'The miller.');
  write('world/factions/guild.md', 'faction', 'Guild', 'Grain buyers.');
  write('world/books/ledger.md', 'book', 'Ledger', 'Old debts.');
  write('world/lore/marsh.md', 'lore', 'Marsh', 'Wet ground.');
  write('world/handouts/notice.md', 'handout', 'Notice', 'A bounty.');
  write('world/events/0001-bell.md', 'event', 'Bell', 'It rings.');
  const manifest = DnD.worldManifestText(game, { threadId: game.state.activeThreadId });
  const headings = ['## 地点', '## 路线', '## NPC', '## 派系', '## 书籍', '## 设定 / 传说', '## 手札', '## 事件', '## 笔记'];
  const positions = headings.map((heading) => manifest.indexOf(heading));
  assert.ok(positions.every((position) => position >= 0), manifest);
  for (let i = 1; i < positions.length; i += 1) {
    assert.ok(positions[i] > positions[i - 1], manifest);
  }
  const locationLine = manifest.split('\n').find((line) => line.includes('world/locations/mill.md'));
  assert.ok(locationLine);
  assert.doesNotMatch(locationLine, /\[location\]/);
  const locationAt = manifest.indexOf(locationLine);
  assert.ok(locationAt > positions[0] && locationAt < positions[1], manifest);
  assert.doesNotMatch(manifest, /## 其他/);
  assert.doesNotMatch(manifest, /## 任务/);
});

test('prompts: world fs replaces brief, campaign notes and full session log', () => {
  const game = sampleGame();
  game.campaignNotes = 'FULL_CAMPAIGN_NOTES_SHOULD_NOT_APPEAR';
  game.state.dmNotes = 'FULL_DM_NOTES_SHOULD_APPEAR';
  const dmFile = DnD.worldFileByPath(game, 'world/notes/dm.md');
  dmFile.body = 'FULL_DM_NOTES_SHOULD_APPEAR';
  dmFile.summary = 'FULL_DM_NOTES_SHOULD_APPEAR';
  game.sessions[0].content = 'OLD_HEAD_SENTINEL\n' + 'x'.repeat(3000) + '\nTAIL_SENTINEL';
  DnD.worldWrite(game, { path: 'world/npcs/misha.md', kind: 'npc', title: 'Misha', summary: 'Guard', body: 'BODY_SECRET' });
  DnD.worldPin(game, { path: 'world/npcs/misha.md', threadId: game.state.activeThreadId });
  const prompt = DnD.buildDMSystemPrompt({ game, content: { files: { 'dm/screen.md': 'SCREEN_TEXT', 'dm/adventure.md': 'ADVENTURE_TEXT' } }, settings: { contextMode: 'standard', contentInjection: 'retrieval' } });
  assert.match(prompt, /# World 文件索引/);
  assert.match(prompt, /world\/npcs\/misha.md/);
  assert.match(prompt, /SCREEN_TEXT/);
  assert.doesNotMatch(prompt, /ADVENTURE_TEXT/);
  assert.doesNotMatch(prompt, /FULL_CAMPAIGN_NOTES_SHOULD_NOT_APPEAR/);
  assert.match(prompt, /# DM Notes/);
  assert.match(prompt, /FULL_DM_NOTES_SHOULD_APPEAR/);
  assert.match(prompt, /world\/notes\/dm\.md — 已注入prompt/);
  assert.match(prompt, /world\/notes\/campaign-card\.md — 已注入prompt/);
  assert.doesNotMatch(prompt, /world\/notes\/dm\.md \[note\]/);
  assert.doesNotMatch(prompt, /world\/notes\/campaign-card\.md \[note\]/);
  assert.doesNotMatch(prompt, /BODY_SECRET/);
  assert.doesNotMatch(prompt, /OLD_HEAD_SENTINEL/);
  assert.match(prompt, /TAIL_SENTINEL/);
  assert.match(prompt, /world_lookup/);
  assert.match(prompt, /base_rev/);
  assert.ok(prompt.indexOf('world/notes/campaign-card.md') > prompt.indexOf(DnD.PROMPT_CACHE_MARKER));
});

test('worldfs: backup and full save round-trip preserve world files', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/lore/marsh.md', kind: 'lore', title: 'Marsh', summary: 'Wet', body: 'Fog.' });
  const b = DnD.backupGame(game, 'before');
  DnD.worldFileByPath(game, 'world/lore/marsh.md').body = 'CHANGED';
  DnD.restoreBackup(game, b.id);
  assert.equal(DnD.worldFileByPath(game, 'world/lore/marsh.md').body, 'Fog.');
  const exported = DnD.exportSave(game);
  const imported = DnD.importSave(exported);
  assert.equal(DnD.worldFileByPath(imported, 'world/lore/marsh.md').body, 'Fog.');
});

test('worldfs: stats and original-compatible export include world files', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/lore/marsh.md', kind: 'lore', title: 'Marsh', summary: 'Wet', body: 'Fog.' });
  assert.equal(DnD.gameStats(game).worldFiles, 3); // campaign card + dm notes + marsh
  const cli = DnD.exportForCli(game);
  assert.ok(Array.isArray(cli.worldFiles));
  assert.ok(cli.worldFiles.some((file) => file.path === 'world/lore/marsh.md'));
});

test('worldfs: public index only returns campaign notes and handouts', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/npcs/misha.md', kind: 'npc', title: 'Misha', summary: 'Secret', body: 'SECRET' });
  DnD.worldWrite(game, { path: 'world/handouts/notice.md', kind: 'handout', title: 'Notice', summary: 'Public', body: 'PUBLIC' });
  const publicPaths = DnD.worldIndex(game, { publicOnly: true }).map((e) => e.path);
  assert.ok(publicPaths.includes('world/notes/campaign-card.md'));
  assert.ok(publicPaths.includes('world/handouts/notice.md'));
  assert.ok(!publicPaths.includes('world/npcs/misha.md'));
});

test('worldfs: index can include archived files for DM review', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, { path: 'world/lore/old.md', kind: 'lore', title: 'Old', summary: 'Old', body: 'old' });
  DnD.worldArchive(game, { path: f.path, base_rev: 1 });
  assert.equal(DnD.worldIndex(game, { kind: 'lore' }).length, 0);
  assert.equal(DnD.worldIndex(game, { kind: 'lore', includeArchived: true }).length, 1);
});

test('worldfs: archive cap refuses to create more archived files', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, { path: 'world/lore/live.md', kind: 'lore', title: 'Live', summary: 'Live', body: 'live' });
  for (let i = 0; i < 3000; i++) {
    game.worldFs.files[`world/lore/old${i}.md`] = { path: `world/lore/old${i}.md`, kind: 'lore', archived: true, rev: 1, body: '', title: 'old', summary: '', tags: [], aliases: [], meta: {}, createdAt: 'x', updatedAt: 'x' };
  }
  assert.throws(() => DnD.worldArchive(game, { path: f.path, base_rev: 1 }), /archive|capacity|limit/i);
});

test('worldfs: thread scope requires a thread id', () => {
  const game = sampleGame();
  assert.throws(() => DnD.worldWrite(game, { path: 'world/notes/side.md', kind: 'note', title: 'Side', scope: 'thread' }), /thread/i);
});

test('worldfs: npc file metadata mirrors state on load and name updates', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'Guard' }, { content: {} });
  game.state.npcs[0].status = 'alive';
  game.state.npcs[0].location = 'gate';
  DnD.worldFileByPath(game, 'world/npcs/misha.md').meta.status = 'stale';
  DnD.worldFileByPath(game, 'world/npcs/misha.md').meta.location = 'stale';
  const loaded = DnD.ensureGame(game);
  assert.equal(DnD.worldFileByPath(loaded, 'world/npcs/misha.md').meta.status, 'alive');
  assert.equal(DnD.worldFileByPath(loaded, 'world/npcs/misha.md').meta.location, 'gate');
  DnD.executeTool(loaded, 'npc', { action: 'set', id: 'misha', name: 'Misha Vorn' }, { content: {} });
  assert.equal(DnD.worldFileByPath(loaded, 'world/npcs/misha.md').title, 'Misha Vorn');
});

test('worldfs: DM2 cannot append to campaign notes', () => {
  const game = sampleGame();
  const blocked = DnD.executeWorldTool(game, 'world_append', { path: 'world/notes/campaign.md', text: 'x' }, { content: {} });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /not allowed|forbidden/i);
});

test('worldfs: DM2 cannot read or append thread-scoped files', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/notes/side.md', kind: 'note', title: 'Side', body: 'SIDE', scope: 'thread', threadId: 'side' });
  const read = DnD.executeWorldTool(game, 'world_read', { path: 'world/notes/side.md', mode: 'full' }, { content: {} });
  assert.equal(read.ok, false);
  const append = DnD.executeWorldTool(game, 'world_append', { path: 'world/notes/side.md', text: 'x' }, { content: {} });
  assert.equal(append.ok, false);
});

test('worldfs: append refuses an archived file', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, { path: 'world/lore/old.md', kind: 'lore', title: 'Old', summary: 'Old', body: 'old' });
  DnD.worldArchive(game, { path: f.path, base_rev: 1 });
  assert.throws(() => DnD.worldAppend(game, { path: f.path, text: 'new', base_rev: 2 }), /archived/i);
});

test('worldfs: tool-level thread_id creates a thread-scoped file', () => {
  const game = sampleGame();
  const write = DnD.executeTool(game, 'world_write', {
    path: 'world/notes/side-tool.md', kind: 'note', title: 'Side Tool', body: 'SIDE_TOOL',
    scope: 'thread', thread_id: 'side'
  }, { content: {}, threadId: 'main' });
  assert.equal(write.ok, true);
  const file = DnD.worldFileByPath(game, 'world/notes/side-tool.md');
  assert.equal(file.scope, 'thread');
  assert.equal(file.threadId, 'side');
  assert.equal(DnD.worldLookup(game, { name: 'Side Tool', threadId: 'main' }).length, 0);
  assert.equal(DnD.worldLookup(game, { name: 'Side Tool', threadId: 'side' }).length, 1);
});

test('worldfs: main line cannot write/append/archive a side-line thread file', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/notes/side.md', kind: 'note', title: 'Side', body: 'SIDE', scope: 'thread', threadId: 'side' });
  const write = DnD.executeTool(game, 'world_write', { path: 'world/notes/side.md', summary: 'hijack', base_rev: 1 }, { content: {}, threadId: 'main' });
  assert.equal(write.ok, false);
  const append = DnD.executeTool(game, 'world_append', { path: 'world/notes/side.md', text: 'hijack', base_rev: 1 }, { content: {}, threadId: 'main' });
  assert.equal(append.ok, false);
  const archive = DnD.executeTool(game, 'world_archive', { path: 'world/notes/side.md', base_rev: 1 }, { content: {}, threadId: 'main' });
  assert.equal(archive.ok, false);
});

test('worldfs: DM body write clears autoBody so npc set notes appends instead of erasing', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'stub' }, { content: {} });
  const file = DnD.worldFileByPath(game, 'world/npcs/misha.md');
  DnD.worldWrite(game, { path: file.path, body: 'LONG DM BODY WITH SECRETS', base_rev: file.rev }, { actor: 'dm1', threadId: 'main' });
  assert.equal(DnD.worldFileByPath(game, file.path).meta.autoBody, false);
  DnD.executeTool(game, 'npc', { action: 'set', id: 'misha', notes: 'short new note' }, { content: {} });
  assert.match(DnD.worldFileByPath(game, file.path).body, /LONG DM BODY WITH SECRETS/);
});

test('worldfs: recent changes are filtered by thread visibility', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/notes/side-recent.md', kind: 'note', title: 'Side Recent', summary: 'SIDE_RECENT_SUMMARY', body: 'SIDE_RECENT', scope: 'thread', threadId: 'side' });
  const mainPrompt = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: { contextMode: 'standard', contentInjection: 'retrieval' } });
  assert.doesNotMatch(mainPrompt, /SIDE_RECENT_SUMMARY/);
  const dm2Prompt = DnD.buildWorldDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.doesNotMatch(dm2Prompt, /SIDE_RECENT_SUMMARY/);
});

test('worldfs: public read excludes secret/dm/archived files', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/notes/campaign.md', kind: 'note', title: 'Campaign', body: 'PUBLIC_CANON', visibility: 'players' });
  const read = DnD.worldRead(game, { path: 'world/notes/campaign.md', mode: 'full', publicOnly: true });
  assert.match(read.text, /PUBLIC_CANON/);
  DnD.worldWrite(game, { path: 'world/notes/campaign.md', base_rev: 1, secret: true });
  assert.throws(() => DnD.worldRead(game, { path: 'world/notes/campaign.md', mode: 'full', publicOnly: true }), /not found|visible|public/i);
});

test('worldfs: old backup without worldFs migrates the backup notes', () => {
  const game = sampleGame();
  game.campaignNotes = 'CURRENT_GAME_NOTES';
  const backup = DnD.backupGame(game, 'old');
  delete backup.worldFs;
  backup.campaignNotes = 'BACKUP_NOTES';
  DnD.restoreBackup(game, backup.id);
  assert.match(DnD.worldFileByPath(game, 'world/notes/campaign.md').body, /BACKUP_NOTES/);
});

test('worldfs: set_scene replaces the previous automatic location pin', () => {
  const game = sampleGame();
  DnD.worldWrite(game, { path: 'world/locations/orlane/a.md', kind: 'location', title: 'A', summary: 'A' });
  DnD.worldWrite(game, { path: 'world/locations/orlane/b.md', kind: 'location', title: 'B', summary: 'B' });
  DnD.executeTool(game, 'set_scene', { location: 'A' }, { content: {} });
  DnD.executeTool(game, 'set_scene', { location: 'B' }, { content: {} });
  const thread = DnD.activeThread(game);
  const pins = game.worldFs.pins[thread.id] || [];
  assert.ok(pins.includes('world/locations/orlane/b.md'));
  assert.ok(!pins.includes('world/locations/orlane/a.md'));
});

test('worldfs: world_index limit caps the tool output', () => {
  const game = sampleGame();
  for (let i = 0; i < 60; i++) DnD.worldWrite(game, { path: `world/lore/f${i}.md`, kind: 'lore', title: `F${i}`, summary: `S${i}` });
  const res = DnD.executeTool(game, 'world_index', { kind: 'lore', limit: 5 }, { content: {} });
  assert.equal(res.ok, true);
  const lines = res.result.split('\n').filter((line) => line.startsWith('world/'));
  assert.equal(lines.length, 5);
  assert.match(res.result, /more|还有/i);
});

test('worldfs: replace requires a body', () => {
  const game = sampleGame();
  const f = DnD.worldWrite(game, { path: 'world/lore/replace.md', kind: 'lore', title: 'Replace', summary: 'R', body: 'KEEP' });
  assert.throws(() => DnD.worldWrite(game, { path: f.path, base_rev: 1, mode: 'replace', title: 'Replace', summary: 'R' }), /body/i);
  assert.equal(DnD.worldFileByPath(game, f.path).body, 'KEEP');
});

test('worldfs: DM2 npc_update syncs the NPC world file', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'stub' }, { content: {} });
  const res = DnD.executeWorldTool(game, 'npc_update', { id: 'misha', notes: 'WORLD_LAYER_NOTE' }, { content: {} });
  assert.equal(res.ok, true);
  assert.match(DnD.worldFileByPath(game, 'world/npcs/misha.md').summary, /WORLD_LAYER_NOTE/);
});

test('worldfs: show_handout persists a public handout file', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'show_handout', { title: 'Notice', markdown: 'GATE CLOSES AT DUSK' }, { content: {}, threadId: 'main' });
  assert.equal(res.ok, true);
  const file = Object.values(game.worldFs.files).find((f) => f.kind === 'handout');
  assert.ok(file);
  assert.equal(file.visibility, 'players');
  assert.match(file.body, /GATE CLOSES AT DUSK/);
});

test('worldfs: load caps an oversized world file map', () => {
  const raw = sampleGame();
  raw.worldFs = { version: 1, files: {}, recent: [], pins: {}, seq: 0 };
  for (let i = 0; i < 5001; i++) {
    raw.worldFs.files[`world/lore/f${i}.md`] = { path: `world/lore/f${i}.md`, kind: 'lore', title: `F${i}`, summary: `S${i}`, body: '', rev: 1 };
  }
  const game = DnD.ensureGame(raw);
  assert.ok(Object.keys(game.worldFs.files).length <= 5000);
});

test('worldfs: legacy seed prompt keeps a short adventure excerpt', () => {
  const game = sampleGame();
  game.meta.source = 'seed';
  const prompt = DnD.buildDMSystemPrompt({ game, content: { files: { 'dm/adventure.md': 'LEGACY_ADVENTURE_TEXT' } }, settings: { contextMode: 'standard', contentInjection: 'retrieval' } });
  assert.match(prompt, /冒险摘要/);
  assert.match(prompt, /LEGACY_ADVENTURE_TEXT/);
});

test('worldfs: re-adding a deleted NPC restores the archived file', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'first' }, { content: {} });
  DnD.executeTool(game, 'npc', { action: 'delete', id: 'misha' }, { content: {} });
  const add = DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'second' }, { content: {} });
  assert.equal(add.ok, true);
  assert.equal(DnD.worldFileByPath(game, 'world/npcs/misha.md').archived, false);
  assert.match(DnD.worldFileByPath(game, 'world/npcs/misha.md').body, /second/);
});

test('worldfs: session card lists event index without full descriptions', () => {
  const game = eventScenarioGame();
  const card = DnD.sessionCardLines(game).join('\n');
  assert.match(card, /参考节拍，不是必做清单；事件不是队列，不要按列表顺序自动推进；事件未发生不发放 XP；按玩家行动决定是否发生/);
  assert.match(card, /world\/events\/plan-s1--e1\.md/);
  assert.match(card, /触发：Session 1；磨坊；Nessa；谈判/);
  assert.doesNotMatch(card, /FULL_EVENT_DESCRIPTION/);
  const eventPath = 'world/events/plan-s1--e1.md';
  DnD.worldArchive(game, { path: eventPath, base_rev: DnD.worldFileByPath(game, eventPath).rev });
  assert.doesNotMatch(DnD.sessionCardLines(game).join('\n'), /world\/events\/plan-s1--e1\.md/);
});

test('prompts: DM1 hides plan event cards but keeps runtime events; DM2 keeps both', () => {
  const game = eventScenarioGame();
  DnD.worldWrite(game, {
    path: 'world/events/0001-runtime.md',
    kind: 'event',
    title: 'Bell',
    summary: 'A bell rings.',
    body: 'RUNTIME_EVENT_BODY'
  });
  const dm1 = DnD.worldManifestText(game, { threadId: game.state.activeThreadId, excludeEvents: true });
  assert.doesNotMatch(dm1, /world\/events\/plan-s1--e1\.md/);
  assert.match(dm1, /world\/events\/0001-runtime\.md/);
  const dm2 = DnD.worldManifestText(game, { threadId: game.state.activeThreadId });
  assert.match(dm2, /world\/events\/plan-s1--e1\.md/);
  assert.match(dm2, /world\/events\/0001-runtime\.md/);
  const prompt = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(prompt, /world\/events\/0001-runtime\.md/);
  assert.match(prompt, /参考节拍，不是必做清单；事件不是队列，不要按列表顺序自动推进；事件未发生不发放 XP；按玩家行动决定是否发生/);
  const thread = game.state.threads.find((entry) => entry.id === game.state.activeThreadId);
  DnD.worldPin(game, { path: 'world/events/plan-s1--e1.md', threadId: game.state.activeThreadId });
  DnD.worldPin(game, { path: 'world/events/0001-runtime.md', threadId: game.state.activeThreadId });
  const working = DnD.worldWorkingSetText(game, thread, { excludeEvents: true });
  assert.doesNotMatch(working, /world\/events\/plan-s1--e1\.md/);
  assert.match(working, /world\/events\/0001-runtime\.md/);
  const normalWorking = DnD.worldWorkingSetText(game, thread, {});
  assert.match(normalWorking, /world\/events\/plan-s1--e1\.md/);
});

test('worldfs: session card caps the event index with an actionable hint', () => {
  const game = eventScenarioGame();
  const events = Array.from({ length: 31 }, (_, index) => ({
    id: `e${index + 1}`,
    label: `Event ${index + 1}`,
    kind: 'other',
    xp: 10,
    once: true,
    trigger: `Session 1；地点 ${index + 1}；人物；起因`,
    description: `Description ${index + 1}`
  }));
  game.scenario.sessionPlan[0].keyEvents = events;
  DnD.ensureGame(game);
  const card = DnD.sessionCardLines(game).join('\n');
  assert.match(card, /仅列前 30 个，其余用 world_index kind=event 查看/);
  assert.match(card, /事件索引已截断/);
  assert.match(card, /world_index kind=event/);
  assert.match(card, /Event 30/);
  assert.doesNotMatch(card, /Event 31/);
  assert.doesNotMatch(card, /Description 30/);
});

test('worldfs: event index stops at its own character budget', () => {
  const game = eventScenarioGame();
  const events = Array.from({ length: 30 }, (_, index) => ({
    id: `e${index + 1}`,
    label: `Event ${index + 1}`,
    kind: 'other',
    xp: 10,
    once: true,
    trigger: `Session 1；${'x'.repeat(110)}`,
    description: `Description ${index + 1}`
  }));
  game.scenario.sessionPlan[0].keyEvents = events;
  DnD.ensureGame(game);
  const card = DnD.sessionCardLines(game).join('\n');
  assert.match(card, /world_index kind=event/);
  assert.match(card, /仅列前 \d+ 个/);
  assert.match(card, /Event 1（/);
  assert.doesNotMatch(card, /Event 30/);
  assert.doesNotMatch(card, /Event 29/);
});

test('worldfs: event rotation archives runtime events but not plan cards', () => {
  const game = eventScenarioGame();
  DnD.worldWrite(game, {
    path: 'world/events/0001-runtime.md',
    kind: 'event',
    title: 'Runtime',
    summary: 'R',
    body: 'B'
  });
  const archived = DnD.worldRotateKind(game, 'event', 0);
  assert.equal(archived.length, 1);
  assert.equal(archived[0], 'world/events/0001-runtime.md');
  assert.equal(DnD.worldFileByPath(game, 'world/events/0001-runtime.md').archived, true);
  assert.equal(DnD.worldFileByPath(game, 'world/events/plan-s1--e1.md').archived, false);
});

test('worldfs: direct npc world_write without meta.npcId syncs state summary', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha', notes: 'stub' }, { content: {} });
  const file = DnD.worldFileByPath(game, 'world/npcs/misha.md');
  DnD.worldWrite(game, { path: file.path, summary: 'DM_SUMMARY', body: 'DM_BODY', base_rev: file.rev }, { actor: 'dm1', threadId: 'main' });
  assert.equal(game.state.npcs[0].notes, 'DM_SUMMARY');
  const loaded = DnD.ensureGame(game);
  assert.equal(DnD.worldFileByPath(loaded, 'world/npcs/misha.md').summary, 'DM_SUMMARY');
  assert.match(DnD.worldFileByPath(loaded, 'world/npcs/misha.md').body, /DM_BODY/);
});
