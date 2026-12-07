import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { sampleGame } = createFixtures(DnD);

test('save-files: exportLocalSave keeps backups and strips credential fields', () => {
  const game = sampleGame();
  game.backups = [{ id: 'b1', state: { secret: true }, note: 'keep sk-looking text' }];
  game.meta = { ...(game.meta || {}), savePath: 'imports/old.json' };
  game.apiKey = 'sk-secret';
  const data = DnD.exportLocalSave(game);
  assert.equal(data.format, 'dnd-open-save');
  assert.equal(data.version, 1);
  assert.equal(data.app.name, 'DnD Open Table');
  assert.equal(data.game.backups.length, 1);
  assert.equal(data.game.backups[0].id, 'b1');
  assert.equal(data.game.backups[0].note, 'keep sk-looking text');
  assert.equal(data.game.meta.savePath, undefined);
  assert.equal(data.game.apiKey, undefined);
  assert.equal(data.game.id, game.id);
});

test('save-files: exportLocalSave keeps chat, rolls, sessions and worldFs', () => {
  const game = sampleGame();
  DnD.pushChat(game, { role: 'player', characterId: 'kael', text: 'I look around.' });
  DnD.pushRoll(game, { expression: '1d20', reason: 'test', secret: true, results: [{ parts: [], total: 10 }] });
  const data = DnD.exportLocalSave(game);
  assert.ok(data.game.chat.some((m) => m.text === 'I look around.'));
  assert.equal(data.game.rolls.length, game.rolls.length);
  assert.equal(data.game.sessions.length, game.sessions.length);
  assert.equal(
    data.game.worldFs.files['world/notes/campaign-card.md'].body,
    game.worldFs.files['world/notes/campaign-card.md'].body
  );
});

test('save-files: exportLocalSave does not mutate the input game', () => {
  const game = sampleGame();
  game.meta = { ...(game.meta || {}), savePath: 'imports/old.json' };
  game.apiKey = 'sk-secret';
  DnD.exportLocalSave(game);
  assert.equal(game.meta.savePath, 'imports/old.json');
  assert.equal(game.apiKey, 'sk-secret');
});

test('save-files: readSaveGame round-trips wrapper and bare game, preserving id', () => {
  const game = sampleGame();
  const wrapper = DnD.exportLocalSave(game);
  assert.equal(DnD.readSaveGame(wrapper).id, game.id);
  assert.equal(DnD.readSaveGame(DnD.deepClone(game)).id, game.id);
  const bare = { id: game.id, state: game.state, characters: game.characters, players: game.players, rolls: game.rolls, sessions: game.sessions };
  assert.equal(DnD.readSaveGame(bare).id, game.id);
});

test('save-files: readSaveGame accepts dnd-open-game and clears meta.savePath', () => {
  const game = sampleGame();
  game.meta = { ...(game.meta || {}), savePath: 'imports/old.json' };
  const raw = { ...DnD.deepClone(game), format: 'dnd-open-game' };
  const read = DnD.readSaveGame(raw);
  assert.equal(read.id, game.id);
  assert.equal(read.meta.savePath, undefined);
  assert.equal(raw.meta.savePath, 'imports/old.json');
});

test('save-files: readSaveGame rejects unsupported formats with a readable error', () => {
  assert.throws(() => DnD.readSaveGame(null), /save file/i);
  assert.throws(() => DnD.readSaveGame({ format: 'something-else' }), /unrecognised save format/i);
});

test('save-files: importSave clears meta.savePath', () => {
  const game = sampleGame();
  const data = DnD.exportLocalSave({ ...game, meta: { savePath: 'imports/x.json' } });
  const imported = DnD.importSave(data);
  assert.equal(imported.meta?.savePath, undefined);
  assert.equal(imported.meta.source, 'import');
});

test('save-files: reasoning trace keeps only the newest ten turns and caps text', () => {
  const game = sampleGame();
  for (let i = 0; i < 12; i += 1) {
    DnD.recordReasoningTrace(game, {
      actor: 'dm1',
      actorName: 'DM1',
      threadId: 'main',
      model: 'mock',
      provider: 'openai',
      calls: [{
        phase: 'main',
        reasoning: [{ kind: 'reasoning_content', text: `step ${i}` }]
      }]
    });
  }
  const trace = game.meta.reasoningTrace;
  assert.equal(trace.length, 10);
  assert.equal(trace[0].calls[0].reasoning[0].text, 'step 2');
  assert.equal(trace.at(-1).calls[0].reasoning[0].text, 'step 11');
  assert.equal(DnD.readSaveGame(DnD.exportLocalSave(game)).meta.reasoningTrace.length, 10);

  const huge = 'x'.repeat(25000);
  DnD.recordReasoningTrace(game, {
    actor: 'ai',
    actorName: 'Mira',
    characterId: 'mira',
    threadId: 'main',
    calls: [{ phase: 'main', reasoning: [{ kind: 'reasoning_content', text: huge }] }]
  });
  const last = game.meta.reasoningTrace.at(-1);
  assert.equal(last.calls[0].reasoning[0].text.length, 20000);
});

test('save-files: reasoning trace keeps the closing call and dedupes text', () => {
  const game = sampleGame();
  const calls = Array.from({ length: 13 }, (_, index) => ({
    phase: 'main',
    reasoning: [{ kind: 'reasoning_content', text: `call ${index}` }]
  }));
  calls.push({ phase: 'closing', reasoning: [{ kind: 'reasoning_content', text: 'closing' }] });
  DnD.recordReasoningTrace(game, { actor: 'dm1', calls });
  const trace = game.meta.reasoningTrace.at(-1);
  assert.equal(trace.calls.length, 12);
  assert.equal(trace.calls[0].reasoning[0].text, 'call 2');
  assert.equal(trace.calls.at(-1).phase, 'closing');
  assert.equal(trace.calls.at(-1).reasoning[0].text, 'closing');

  const deduped = DnD.normalizeReasoningTrace([{
    calls: [{ phase: 'main', reasoning: [{ kind: 'reasoning_content', text: 'same' }, { kind: 'content_tag', text: 'same' }] }]
  }]);
  assert.equal(deduped[0].calls[0].reasoning.length, 1);
});

test('save-files: reasoning trace is local-only', () => {
  const game = sampleGame();
  DnD.recordReasoningTrace(game, {
    actor: 'dm2',
    actorName: 'DM2',
    calls: [{ phase: 'main', reasoning: [{ kind: 'reasoning_content', text: 'world plan' }] }]
  });
  const local = DnD.exportLocalSave(game);
  assert.equal(local.game.meta.reasoningTrace.length, 1);
  const shared = DnD.exportSave(game);
  assert.equal(shared.game.meta.reasoningTrace, undefined);
});
