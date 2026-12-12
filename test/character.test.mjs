import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

const LS_KEY = 'dnd-open.characters.v1';

function loadCharacter(options = {}) {
  const storage = makeStorage();
  if (options.legacy) {
    storage.setItem(LS_KEY, JSON.stringify({
      format: 'dnd-open-character-library',
      version: 1,
      characters: options.legacy
    }));
  }
  const { DnD, context } = loadCore({ Blob, Response, localStorage: storage });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'character.js'), 'utf8'), context);
  const created = [];
  if (options.backend) {
    DnD.ApiConfig = { info: () => ({ mode: 'server' }) };
    DnD.FileLibrary = {
      create(kind) {
        created.push(kind);
        return options.backend;
      }
    };
  }
  return { DnD, storage, created };
}

// Minimal stand-in for DnD.FileLibrary.create(kind); mirrors the HTTP adapter's
// surface (list/get/put/remove/init) and records every call for assertions.
function fakeBackend(spec = {}) {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const backend = {
    initialized: !!spec.initialized,
    items: (spec.items || []).map((entry) => ({ id: entry.id, item: clone(entry.item) })),
    warnings: spec.warnings || [],
    truncated: !!spec.truncated,
    failList: !!spec.failList,
    failPut: !!spec.failPut,
    failPutAt: spec.failPutAt || 0,
    failRemove: !!spec.failRemove,
    calls: []
  };
  backend.list = async () => {
    backend.calls.push(['list']);
    if (backend.failList) throw new Error('library offline');
    return {
      initialized: backend.initialized,
      items: backend.items.map((entry) => ({ id: entry.id, item: clone(entry.item) })),
      warnings: backend.warnings.slice(),
      truncated: backend.truncated
    };
  };
  backend.put = async (item) => {
    backend.calls.push(['put', item.id]);
    if (backend.failPut) throw new Error('disk full');
    if (backend.failPutAt && backend.calls.filter((call) => call[0] === 'put').length === backend.failPutAt) {
      throw new Error('disk full');
    }
    const record = { id: item.id, item: clone(item) };
    const idx = backend.items.findIndex((entry) => entry.id === item.id);
    if (idx >= 0) backend.items[idx] = record;
    else backend.items.push(record);
    return { ok: true, id: item.id };
  };
  backend.remove = async (id) => {
    backend.calls.push(['remove', id]);
    if (backend.failRemove) throw new Error('delete failed');
    backend.items = backend.items.filter((entry) => entry.id !== id);
    return { ok: true, removed: true };
  };
  backend.init = async () => {
    backend.calls.push(['init']);
    backend.initialized = true;
    return { ok: true };
  };
  return backend;
}

function callsOf(backend, name) {
  return backend.calls.filter((call) => call[0] === name);
}

function sampleCard(overrides = {}) {
  return {
    format: 'dnd-open-character',
    version: 1,
    name: 'Kael Thorn',
    race: 'Human',
    class: 'Fighter',
    subclass: 'Battle Master',
    level: 3,
    background: 'Soldier',
    alignment: 'Lawful Good',
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    proficiency: {
      saves: ['str', 'con'],
      skills: ['athletics', 'perception', 'survival'],
      expertise: [],
      tools: ['gaming set'],
      languages: ['Common']
    },
    combat: {
      ac: 18,
      speed: 30,
      hp: { current: 28, max: 28, temp: 0 },
      hitDice: { total: '3d10', remaining: 3 }
    },
    attacks: [{ name: 'Longsword', bonus: 5, damage: '1d8+3 slashing', notes: '' }],
    equipment: ['Longsword', 'Shield', 'Explorer pack'],
    features: ['Second Wind', 'Action Surge'],
    spells: { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
    currency: { cp: 0, sp: 0, ep: 0, gp: 12, pp: 0 },
    xp: 900,
    personality: {
      traits: 'Always keeps his gear clean.',
      ideals: 'A soldier protects the people behind him.',
      bonds: 'Owes his life to an old sergeant.',
      flaws: 'Cannot walk away from a challenge.'
    },
    notes: 'Weathered coat, careful eyes, a dry sense of humor.',
    card: {
      mode: 'free',
      concept: 'A veteran who wants one quiet job.',
      tags: ['frontline', 'veteran']
    },
    ...overrides
  };
}

test('character: normalizes a full card and derives combat values', () => {
  const { DnD } = loadCharacter();
  const c = DnD.Character.normalize(sampleCard());
  assert.equal(c.format, 'dnd-open-character');
  assert.equal(c.name, 'Kael Thorn');
  assert.equal(c.background, 'Soldier');
  assert.equal(c.card.mode, 'free');
  assert.equal(c.combat.initiative, 2);
  assert.equal(c.senses.passivePerception, 13);
  assert.equal(c.proficiency.bonus, 2);
  assert.equal(c.combat.hp.max, 28);

  const derived = DnD.Character.normalize({
    name: 'Bare Minimum',
    race: 'Dwarf',
    class: 'Wizard',
    level: 3,
    background: '通用',
    abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 }
  });
  assert.ok(derived.combat.hp.max > 1);
  assert.equal(derived.combat.hitDice.total, '3d6');
  assert.equal(derived.combat.ac, 12);
});

test('character: inventory items keep tags, equipment slots and short descriptions', () => {
  const { DnD } = loadCharacter();
  const c = DnD.Character.normalize(sampleCard({
    equipment: [],
    inventory: [
      { name: 'Longsword', tags: ['武器'], slot: 'weapon', equipped: true, description: '1d8+3 挥砍。' },
      { name: 'Potion of Healing', tags: '消耗品, 治疗', description: '恢复 2d4+2 HP。' },
      { name: 'Elara 的便条', tags: ['信息'], description: '“地窖第三块砖后。”' },
      { name: '短弓', tags: ['远程'], description: '1d6+2 穿刺。' }
    ]
  }));
  assert.equal(c.inventory.length, 4);
  assert.equal(c.inventory[0].slot, 'weapon');
  assert.equal(c.inventory[0].equipped, true);
  assert.equal(c.inventory[1].tags.join(','), '消耗品,治疗');
  assert.equal(c.inventory[1].slot, '');
  assert.match(c.inventory[2].description, /第三块砖/);
  assert.equal(c.inventory[3].slot, 'weapon');
  assert.equal(c.inventory[3].equipped, false);
  assert.equal(c.equipment.join(','), 'Longsword,Potion of Healing,Elara 的便条,短弓');

  const legacy = DnD.Character.normalize(sampleCard({ inventory: undefined }));
  assert.equal(legacy.inventory.length, 3);
  assert.equal(legacy.inventory[0].name, 'Longsword');
  assert.equal(legacy.inventory[0].slot, 'weapon');
  assert.equal(legacy.inventory[1].name, 'Shield');
  assert.equal(legacy.inventory[1].slot, 'shield');
  assert.equal(legacy.equipment.join(','), 'Longsword,Shield,Explorer pack');

  const exported = DnD.Character.exportJson(c);
  const [imported] = DnD.Character.importJson(exported);
  assert.equal(imported.inventory[0].tags.join(','), '武器');
  assert.equal(imported.inventory[0].slot, 'weapon');
  assert.equal(imported.inventory[0].equipped, true);
  assert.match(DnD.Character.systemPrompt(), /inventory/);
  assert.match(DnD.Character.systemPrompt(), /description/);
  assert.match(DnD.Character.systemPrompt(), /slot/);
  assert.match(DnD.Character.systemPrompt(), /自包含/);
  assert.match(DnD.Character.systemPrompt(), /图例/);
});

test('character: multiline map descriptions survive export/import', () => {
  const { DnD } = loadCharacter();
  const map = [
    '【蛇神神殿地下层·手绘】方位：上北。',
    '图例：B=破败中殿；C=宿舍；D=礼拜堂；E=水牢；F=蛇神之池。',
    '',
    '         B 破败中殿（主拱门）',
    '                 │',
    '   E 水牢 ──石阶──┤        D 礼拜堂'
  ].join('\n');
  const c = DnD.Character.normalize(sampleCard({
    equipment: [],
    inventory: [{ name: '蛇神神殿地下图', tags: ['信息', '地图'], description: map }]
  }));
  assert.ok(c.inventory[0].description.includes('\n         B 破败中殿'));
  const [imported] = DnD.Character.importJson(DnD.Character.exportJson(c));
  assert.equal(imported.inventory[0].description, c.inventory[0].description);
});

test('character: information item updates survive export/import', () => {
  const { DnD } = loadCharacter();
  const c = DnD.Character.normalize(sampleCard({
    equipment: [],
    inventory: [{
      name: '嫌疑人的字条',
      tags: ['信息', '线索'],
      description: '嫌疑人是 A. C。',
      updates: [
        { kind: 'inferred', text: 'A. C. 可能是 Alicia Crane。' },
        { kind: 'confirmed', text: '真名是 Alicia Crane Vell。' }
      ]
    }]
  }));
  assert.equal(c.inventory[0].updates.length, 2);
  assert.equal(c.inventory[0].updates[0].kind, 'inferred');
  const [imported] = DnD.Character.importJson(DnD.Character.exportJson(c));
  assert.equal(imported.inventory[0].updates.length, 2);
  assert.equal(imported.inventory[0].updates[1].kind, 'confirmed');
  assert.match(imported.inventory[0].updates[1].text, /Alicia Crane Vell/);
});

test('character: drops credential-shaped and unsafe fields from imported cards', () => {
  const { DnD } = loadCharacter();
  const c = DnD.Character.normalize({
    ...sampleCard(),
    apiKey: 'sk-should-not-survive',
    authorization: 'Bearer nope',
    nested: { token: 'nope', safe: 'ok' },
    notes: 'Kept notes.'
  });
  assert.equal(c.apiKey, undefined);
  assert.equal(c.authorization, undefined);
  assert.equal(c.nested.token, undefined);
  assert.equal(c.nested.safe, 'ok');
  assert.equal(c.notes, 'Kept notes.');
  assert.doesNotMatch(DnD.Character.exportJson(c), /sk-should-not-survive|Bearer nope/);
});

test('character: validate catches missing fields but allows a complete card', () => {
  const { DnD } = loadCharacter();
  const ok = DnD.Character.validate(sampleCard());
  assert.equal(ok.ok, true);
  assert.equal(ok.problems.length, 0);

  const bad = DnD.Character.validate({ name: '', race: '', class: '', level: 99, abilities: { str: 99 } });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((p) => p.includes('角色名')));
  assert.ok(bad.problems.some((p) => p.includes('职业')));
  assert.ok(bad.problems.some((p) => p.includes('等级')));
  assert.ok(bad.problems.some((p) => p.includes('STR')));
});

test('character: validate warns about a missing next-level route without blocking the card', () => {
  const { DnD } = loadCharacter();
  const missing = DnD.Character.validate(sampleCard());
  assert.equal(missing.ok, true);
  assert.ok(missing.warnings.some((warning) => /升级路线|progression/.test(warning)));
  const routed = DnD.Character.validate(sampleCard({ progression: DnD.basicProgression(5) }));
  assert.equal(routed.ok, true);
  assert.ok(!routed.warnings.some((warning) => /升级路线|progression/.test(warning)));
});

test('character: sample library cards carry a level 2–20 progression', (t) => {
  const { DnD } = loadCharacter();
  const ids = ['aelira', 'bram', 'maro', 'rilla', 'torvald'];
  for (const id of ids) {
    const file = path.join(ROOT, 'library', 'characters', `${id}.json`);
    if (!fs.existsSync(file)) {
      t.skip(`library/characters/${id}.json is not present`);
      return;
    }
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const check = DnD.Character.validate(raw);
    assert.equal(check.ok, true, `${id} should validate`);
    const levels = Object.keys(check.character.progression).map(Number).sort((a, b) => a - b);
    assert.deepEqual(levels, Array.from({ length: 19 }, (_, index) => index + 2), `${id} progression levels`);
    assert.ok(!check.warnings.some((warning) => /升级路线|progression/.test(warning)), `${id} progression warning`);
  }
});

test('character: sample cards use structured equipment instead of attacks', () => {
  const { DnD } = loadCharacter();
  const ids = ['aelira', 'bram', 'maro', 'rilla', 'torvald'];
  let checked = 0;
  for (const id of ids) {
    const file = path.join(ROOT, 'library', 'characters', `${id}.json`);
    if (!fs.existsSync(file)) continue;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.attacks, undefined, `${id} should not carry attacks`);
    assert.equal(raw.equipment, undefined, `${id} should not carry equipment strings`);
    assert.ok((raw.inventory || []).every((item) => item.tier === undefined), `${id} should not store DM-only tier`);
    for (const weapon of (raw.inventory || []).filter((item) => item.slot === 'weapon')) {
      assert.ok(weapon.weaponType, `${id}/${weapon.name} weaponType`);
      assert.match(weapon.damage || '', /^\d+d\d+/, `${id}/${weapon.name} damage`);
      assert.ok(weapon.damageType, `${id}/${weapon.name} damageType`);
      assert.ok(Array.isArray(weapon.weaponProperties), `${id}/${weapon.name} weaponProperties`);
      assert.ok(weapon.range, `${id}/${weapon.name} range`);
    }
    for (const armor of (raw.inventory || []).filter((item) => item.slot === 'armor' || item.slot === 'shield')) {
      assert.ok(Array.isArray(armor.effects) && armor.effects.length, `${id}/${armor.name} effects`);
    }
    const check = DnD.Character.validate(raw);
    assert.equal(check.ok, true, `${id} should validate`);
    assert.ok(!check.warnings.some((warning) => /缺少 damage|属性需求/.test(warning)), `${id} equipment warning`);
    checked++;
  }
  assert.ok(checked >= 3);
});

test('character: prompt enforces the structured equipment format', () => {
  const { DnD } = loadCharacter();
  const prompt = DnD.Character.systemPrompt({ rulesetId: 'dnd5e' });
  assert.match(prompt, /不要输出 `attacks`/);
  assert.match(prompt, /weaponType/);
  assert.match(prompt, /weaponProperties/);
  assert.match(prompt, /requirements/);
  assert.match(prompt, /只有属性需求|没有职业限制/);
  assert.match(prompt, /effects/);
  assert.match(prompt, /quantity/);
  assert.match(prompt, /不要写 `tier`/);

  const example = JSON.parse(prompt.split('```json')[1].split('```')[0]);
  assert.equal('attacks' in example, false);
  assert.equal(example.inventory[0].weaponProperties[0], 'versatile');
  assert.equal(example.inventory[1].effects[0].kind, 'ac');
  assert.equal(example.card.mode, 'free');
  assert.ok(example.inventory.every((item) => item.tier === undefined));

  const card = DnD.Character.normalize(sampleCard());
  const review = DnD.Character.reviewPrompt(card, []);
  assert.match(review, /attacks/);
  assert.match(review, /weaponProperties/);
  assert.match(review, /effects/);

  const repair = DnD.Character.repairPrompt(['missing'], card);
  assert.match(repair, /attacks/);
  assert.match(repair, /weaponProperties/);
});

test('character: cards are independent and can join multiple campaigns', () => {
  const { DnD } = loadCharacter();
  const card = DnD.Character.normalize(sampleCard());
  const stateA = DnD.createCampaign({ name: 'Campaign A' });
  const stateB = DnD.createCampaign({ name: 'Campaign B' });
  const gameA = DnD.createGame({ state: stateA, characters: [] });
  const gameB = DnD.createGame({ state: stateB, characters: [] });

  const a1 = DnD.Character.attachToGame(gameA, card, { controller: 'human' });
  const a2 = DnD.Character.attachToGame(gameA, card, { controller: 'ai' });
  const b1 = DnD.Character.attachToGame(gameB, card, { controller: 'dm' });

  assert.equal(a1.id, 'kael-thorn');
  assert.equal(a2.id, 'kael-thorn-2');
  assert.equal(b1.id, 'kael-thorn');
  assert.equal(gameA.characters[a1.id].combat.hp.current, 28);
  assert.equal(gameA.players[a1.id].controller, 'human');
  assert.equal(gameA.players[a2.id].controller, 'ai');
  assert.equal(gameB.players[b1.id].controller, 'dm');
  assert.equal(gameA.activeCharacterId, a1.id);
  assert.equal(card.card.mode, 'free');
  assert.equal(a1.card, undefined);
});

test('character: joining preserved file ids slugifies before uniqueness', () => {
  for (const ids of [['my_card', 'my_card'], ['my_card', 'my-card'], ['my-card', 'my_card']]) {
    const { DnD } = loadCharacter();
    const game = DnD.createGame({ state: DnD.createCampaign({ name: 'Party' }), characters: [] });
    const first = DnD.Character.attachToGame(game, { ...sampleCard({ name: 'First' }), id: ids[0] }, { controller: 'human' });
    const second = DnD.Character.attachToGame(game, { ...sampleCard({ name: 'Second' }), id: ids[1] }, { controller: 'ai' });

    assert.notEqual(first.id, second.id, ids.join(' + '));
    assert.equal(Object.keys(game.characters).length, 2, ids.join(' + '));
    assert.equal(game.players[first.id].controller, 'human', ids.join(' + '));
    assert.equal(game.players[second.id].controller, 'ai', ids.join(' + '));
    assert.equal(game.state.party.length, 2, ids.join(' + '));
    assert.equal(game.characters[first.id].name, 'First');
    assert.equal(game.characters[second.id].name, 'Second');
  }
});

test('character: save, export, import and library round trip', async () => {
  const { DnD, storage } = loadCharacter();
  await DnD.Character.init();
  const saved = await DnD.Character.save(sampleCard());
  assert.equal(saved.id, 'kael-thorn');
  assert.equal(DnD.Character.list().length, 1);

  const exported = DnD.Character.exportJson(saved);
  assert.match(exported, /dnd-open-character/);
  const [imported] = DnD.Character.importJson(exported);
  assert.equal(imported.name, 'Kael Thorn');
  assert.equal(imported.card.mode, 'import');

  const copy = await DnD.Character.duplicate(saved.id);
  assert.notEqual(copy.id, saved.id);
  assert.equal(DnD.Character.list().length, 2);
  await DnD.Character.remove(copy.id);
  assert.equal(DnD.Character.list().length, 1);
  assert.ok(storage.getItem('dnd-open.characters.v1'));

  const library = DnD.Character.exportLibrary();
  assert.match(library, /dnd-open-character-library/);
  const items = DnD.Character.importJson(library);
  assert.equal(items.length, 1);
});

test('character: player context never includes DM secrets', () => {
  const { DnD } = loadCharacter();
  const scenario = {
    id: 'clockwork-marsh',
    title: 'The Clockwork Marsh',
    premise: 'A marsh village loses an hour every night.',
    tone: 'Cold and investigative.',
    level: { min: 1, max: 3 },
    players: '3–5',
    files: {
      'dm/secrets.md': 'THE BELLKEEPER DID IT.',
      'players/handouts/notice.md': 'The gate closes at dusk.',
      'players/memory/kael.md': 'Old memory.',
      'players/PLAYER-RULES.md': 'Be kind.'
    }
  };
  const context = DnD.Character.playerContext(scenario);
  const serialized = JSON.stringify(context);
  assert.doesNotMatch(serialized, /BELLKEEPER DID IT/);
  assert.doesNotMatch(serialized, /Old memory/);
  assert.match(serialized, /gate closes at dusk/);
});

test('character: prompts carry scenario-safe context, draft and feedback', () => {
  const { DnD } = loadCharacter();
  const scenario = {
    id: 'clockwork-marsh',
    title: 'The Clockwork Marsh',
    premise: 'A marsh village loses an hour every night.',
    files: { 'dm/secrets.md': 'THE BELLKEEPER DID IT.', 'players/handouts/notice.md': 'The gate closes at dusk.' }
  };
  const prompt = DnD.Character.interviewPrompt({
    session: {
      mode: 'scenario',
      scenario,
      preferences: { concept: 'A clockmaker who left the village', level: 2 },
      step: 2,
      draft: { name: 'Nira', race: 'Gnome', class: 'Artificer' },
      transcript: [
        { role: 'user', text: '我想要一个修钟的人。' },
        { role: 'assistant', text: '你希望她为什么离开村子？' }
      ]
    },
    answer: '因为她发现了钟楼里的秘密。'
  });
  assert.match(prompt, /剧情模式/);
  assert.match(prompt, /The Clockwork Marsh/);
  assert.match(prompt, /Nira/);
  assert.match(prompt, /因为她发现了钟楼里的秘密/);
  assert.doesNotMatch(prompt, /BELLKEEPER DID IT/);
  assert.match(prompt, /<character_turn>/);
  assert.match(prompt, /progression/);
  assert.match(prompt, /在问答中确认种族与职业/);
  assert.match(prompt, /生成角色卡时按种族和职业补全 progression/);

  const revision = DnD.Character.revisionPrompt(sampleCard(), '让背景更黑暗，并增加一个旧战友 NPC 钩子。');
  assert.match(revision, /<current_character>/);
  assert.match(revision, /旧战友/);
  assert.match(revision, /<character_json>/);
  assert.match(revision, /progression/);
  assert.match(revision, /同步重建 progression/);

  const review = DnD.Character.reviewPrompt(sampleCard({ background: '' }), ['缺少背景。']);
  assert.match(review, /<character_to_review>/);
  assert.match(review, /缺少背景/);
  assert.match(review, /<character_review>/);
  assert.match(review, /progression 是否按种族和职业补齐到覆盖范围/);

  const repair = DnD.Character.repairPrompt(['缺少背景。'], sampleCard());
  assert.match(repair, /<current_character>/);
  assert.match(repair, /Kael Thorn/);
  assert.match(repair, /缺路线或与等级不符时重建到覆盖范围/);

  const finalize = DnD.Character.interviewPrompt({
    session: {
      mode: 'free',
      preferences: { race: 'Dragonborn', class: 'Fighter', level: 1 },
      transcript: [],
      draft: {}
    },
    finalize: true
  });
  assert.match(finalize, /progression/);
  assert.match(finalize, /种族和职业/);
});

test('character: parses interview turns, final cards and review notes', () => {
  const { DnD } = loadCharacter();
  const turn = DnD.Character.parseTurn(`<character_turn>${JSON.stringify({
    message: '你想让她怎么战斗？',
    options: [
      { label: '远程支援', value: '远程支援，优先控制战场' },
      { label: '近身爆发', value: '近身爆发' }
    ],
    draft: { name: 'Nira', race: 'Gnome', class: 'Wizard', level: 2 },
    done: false
  })}</character_turn>`);
  assert.equal(turn.final, false);
  assert.equal(turn.options.length, 2);
  assert.equal(turn.draft.name, 'Nira');

  const final = DnD.Character.parseTurn(`<character_json>${JSON.stringify(sampleCard())}</character_json>`);
  assert.equal(final.final, true);
  assert.equal(final.character.name, 'Kael Thorn');

  const card = DnD.Character.parseJson(`说明\n<character_json>${JSON.stringify(sampleCard())}</character_json>`);
  assert.equal(card.id, 'kael-thorn');

  const review = DnD.Character.parseReview('<character_review>\n- 补了 HP。\n- 修正了技能。\n</character_review>\n<character_json>{}</character_json>');
  assert.match(review, /补了 HP/);
});
// ---------------------------------------------------------------------------
// File-backed library (server mode)
// ---------------------------------------------------------------------------

test('character: file mode migrates legacy cards into an empty library on first init', async () => {
  const backend = fakeBackend();
  const { DnD, storage, created } = loadCharacter({ backend, legacy: [sampleCard()] });
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.deepEqual(created, ['characters']);
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(info.fileRoot, 'library/characters');
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['kael-thorn']);
  assert.equal(callsOf(backend, 'init').length, 1);
  assert.equal(backend.initialized, true);
  assert.equal(DnD.Character.list().length, 1);
  assert.equal(DnD.Character.list()[0].id, 'kael-thorn');
  assert.ok(storage.getItem(LS_KEY), 'legacy cards stay in IndexedDB as a migration source');
});

test('character: migration keeps the newer copy per updatedAt and preserves file-only cards', async () => {
  const backend = fakeBackend({
    items: [
      { id: 'equal-card', item: { ...sampleCard({ name: 'Equal File' }), id: 'equal-card', updatedAt: '2024-01-01T00:00:00.000Z' } },
      { id: 'file-card', item: { ...sampleCard({ name: 'File Newer' }), id: 'file-card', updatedAt: '2031-01-01T00:00:00.000Z' } },
      { id: 'file-only', item: { ...sampleCard({ name: 'File Only' }), id: 'file-only', updatedAt: '2020-01-01T00:00:00.000Z' } }
    ]
  });
  const { DnD } = loadCharacter({
    backend,
    legacy: [
      { ...sampleCard({ name: 'Local Newer' }), id: 'local-card', updatedAt: '2030-01-01T00:00:00.000Z' },
      { ...sampleCard({ name: 'Equal Local' }), id: 'equal-card', updatedAt: '2024-01-01T00:00:00.000Z' },
      { ...sampleCard({ name: 'Local Older' }), id: 'file-card', updatedAt: '2029-01-01T00:00:00.000Z' }
    ]
  });
  await DnD.Character.init();
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['local-card']);
  const ids = [...DnD.Character.list()].map((card) => card.id).sort();
  assert.deepEqual(ids, ['equal-card', 'file-card', 'file-only', 'local-card']);
  const byId = new Map(DnD.Character.list().map((card) => [card.id, card]));
  assert.equal(byId.get('equal-card').name, 'Equal File');
  assert.equal(byId.get('file-card').name, 'File Newer');
  assert.equal(backend.initialized, true);
});

test('character: untimestamped or invalid file stamps are authoritative over local timestamps', async () => {
  const backend = fakeBackend({
    items: [
      { id: 'no-stamp', item: { ...sampleCard({ name: 'File No Stamp' }), id: 'no-stamp' } },
      { id: 'bad-stamp', item: { ...sampleCard({ name: 'File Bad Stamp' }), id: 'bad-stamp', updatedAt: 'not-a-date' } }
    ]
  });
  const { DnD } = loadCharacter({
    backend,
    legacy: [
      { ...sampleCard({ name: 'Local No Stamp' }), id: 'no-stamp', updatedAt: '2030-01-01T00:00:00.000Z' },
      { ...sampleCard({ name: 'Local Bad Stamp' }), id: 'bad-stamp', updatedAt: '2030-01-01T00:00:00.000Z' }
    ]
  });
  await DnD.Character.init();

  assert.deepEqual(callsOf(backend, 'put'), []);
  const byId = new Map(DnD.Character.list().map((card) => [card.id, card]));
  assert.equal(byId.get('no-stamp').name, 'File No Stamp');
  assert.equal(byId.get('bad-stamp').name, 'File Bad Stamp');
  assert.equal(backend.initialized, true);
});

test('character: a partial migration failure keeps the marker absent and reload retries', async () => {
  const backend = fakeBackend({ failPutAt: 3 });
  const { DnD } = loadCharacter({
    backend,
    legacy: [sampleCard({ name: 'Alpha' }), sampleCard({ name: 'Beta' }), sampleCard({ name: 'Gamma' })]
  });
  await DnD.Character.init();
  let info = DnD.Character.info();
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /只读/);
  assert.equal(DnD.Character.list().length, 0);
  assert.equal(backend.initialized, false);
  assert.equal(callsOf(backend, 'init').length, 0);
  await assert.rejects(DnD.Character.save(sampleCard({ name: 'Delta' })), /只读/);
  await assert.rejects(DnD.Character.remove('alpha'), /只读/);

  backend.failPutAt = 0;
  await DnD.Character.reload();
  info = DnD.Character.info();
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(info.warning, '');
  assert.equal(DnD.Character.list().length, 3);
  assert.equal(backend.initialized, true);
  assert.equal(callsOf(backend, 'init').length, 1);
  assert.deepEqual([...DnD.Character.list()].map((card) => card.id).sort(), ['alpha', 'beta', 'gamma']);
});

test('character: an initialized library is the only truth and uses the filename as id', async () => {
  const backend = fakeBackend({
    initialized: true,
    items: [{ id: 'kael-thorn-2', item: { ...sampleCard({ name: 'Renamed File' }), id: 'kael-thorn' } }]
  });
  const { DnD } = loadCharacter({ backend, legacy: [sampleCard({ name: 'Stale Local' })] });
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.equal(info.storage, 'files');
  assert.deepEqual(callsOf(backend, 'put'), []);
  assert.deepEqual(callsOf(backend, 'init'), []);
  assert.equal(callsOf(backend, 'list').length, 1, 'no extra re-list when already initialized');
  assert.equal(DnD.Character.list().length, 1);
  assert.equal(DnD.Character.list()[0].id, 'kael-thorn-2');
  assert.equal(DnD.Character.list()[0].name, 'Renamed File');
});

test('character: file mode saves and removes only through the backend', async () => {
  const backend = fakeBackend({ initialized: true });
  const { DnD, storage } = loadCharacter({ backend });
  await DnD.Character.init();
  const saved = await DnD.Character.save(sampleCard());
  assert.equal(saved.id, 'kael-thorn');
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['kael-thorn']);
  assert.equal(storage.getItem(LS_KEY), null, 'file mode never writes IndexedDB/localStorage');
  assert.equal(backend.items.length, 1);

  await DnD.Character.remove('kael-thorn');
  assert.deepEqual(callsOf(backend, 'remove').map((call) => call[1]), ['kael-thorn']);
  assert.equal(DnD.Character.list().length, 0);
  assert.equal(storage.getItem(LS_KEY), null);
});

test('character: file mode write failures throw and leave state unchanged', async () => {
  const backend = fakeBackend({ initialized: true });
  const { DnD } = loadCharacter({ backend });
  await DnD.Character.init();
  await DnD.Character.save(sampleCard({ notes: 'Original notes.' }));
  backend.failPut = true;
  await assert.rejects(
    DnD.Character.save(sampleCard({ notes: 'Changed notes.' })),
    /保存到本地文件库失败/
  );
  assert.equal(DnD.Character.list().length, 1);
  assert.equal(backend.items[0].item.notes, 'Original notes.', 'failed save must not touch the stored file');
  assert.equal((await DnD.Character.get('kael-thorn')).notes, 'Original notes.');
  backend.failPut = false;
  backend.failRemove = true;
  await assert.rejects(DnD.Character.remove('kael-thorn'), /删除本地文件库条目失败/);
  assert.equal(DnD.Character.list().length, 1);
  assert.equal(backend.items.length, 1, 'failed remove must keep the stored file');
});

test('character: an unavailable file API enters read-only mode and reload recovers', async () => {
  const backend = fakeBackend({ failList: true });
  const { DnD } = loadCharacter({ backend, legacy: [sampleCard()] });
  await DnD.Character.init();
  let info = DnD.Character.info();
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /本地文件库不可用/);
  assert.equal(DnD.Character.list().length, 0, 'legacy cards are not shown as if they were files');
  await assert.rejects(DnD.Character.save(sampleCard()), /只读/);
  await assert.rejects(DnD.Character.remove('kael-thorn'), /只读/);
  assert.deepEqual(callsOf(backend, 'put'), [], 'readOnly save must not call the backend');
  assert.deepEqual(callsOf(backend, 'remove'), [], 'readOnly remove must not call the backend');

  backend.failList = false;
  await DnD.Character.reload();
  info = DnD.Character.info();
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(DnD.Character.list().length, 1);
});

test('character: backend warnings and truncation surface through info()', async () => {
  const backend = fakeBackend({
    initialized: true,
    warnings: [{ file: 'broken.json', error: 'Unexpected token' }],
    truncated: true
  });
  const { DnD } = loadCharacter({ backend });
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.deepEqual([...info.warnings], [{ file: 'broken.json', error: 'Unexpected token' }]);
  assert.equal(info.truncated, true);
  assert.equal(info.storage, 'files');
});

test('character: browser mode keeps the existing IndexedDB/localStorage behavior', async () => {
  const { DnD, storage } = loadCharacter();
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.equal(info.fileMode, false);
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'localStorage');
  assert.equal(info.fileRoot, '');
  assert.deepEqual([...info.warnings], []);
  assert.equal(info.truncated, false);
  await DnD.Character.save(sampleCard());
  assert.ok(storage.getItem(LS_KEY));
  assert.equal(DnD.Character.list().length, 1);
});
test('character: stable ids preserve valid server stems and prefix reserved names', () => {
  const { DnD } = loadCharacter();
  const longId = `a${'b'.repeat(120)}`;
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'my.card' }).id, 'my.card');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'my_card' }).id, 'my_card');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: longId }).id, longId);
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'CON' }).id, 'id-con');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'nul' }).id, 'id-nul');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'nul.txt' }).id, 'nul-txt');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'com1.backup' }).id, 'com1-backup');
  assert.equal(DnD.Character.normalize({ ...sampleCard({ name: 'Init' }), id: '' }).id, 'id-init');
  assert.equal(DnD.Character.normalize({ ...sampleCard(), id: 'My Card' }).id, 'my-card');
});

test('character: duplicate keeps generated ids within the 121-character server limit', async () => {
  const { DnD } = loadCharacter();
  await DnD.Character.init();
  const longId = `a${'b'.repeat(120)}`;
  const saved = await DnD.Character.save({ ...sampleCard(), id: longId });
  assert.equal(saved.id, longId);

  const first = await DnD.Character.duplicate(saved.id);
  const second = await DnD.Character.duplicate(saved.id);
  for (const copy of [first, second]) {
    assert.ok(copy.id.length <= 121, `${copy.id} is ${copy.id.length} chars`);
    assert.match(copy.id, /^[a-z0-9][a-z0-9._-]{0,120}$/);
  }
  assert.notEqual(first.id, second.id);
});

test('character: dotted and underscored stems survive load, save and remove without duplicates', async () => {
  const backend = fakeBackend({
    initialized: true,
    items: [
      { id: 'my.card', item: { ...sampleCard({ name: 'Dotted' }), id: 'stale-id' } },
      { id: 'my_card', item: { ...sampleCard({ name: 'Underscored' }), id: 'my_card' } }
    ]
  });
  const { DnD } = loadCharacter({ backend });
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.deepEqual([...DnD.Character.list()].map((card) => card.id).sort(), ['my.card', 'my_card']);
  assert.ok(
    [...info.warnings].some((w) => w.file === 'my.card.json' && w.error === 'internal id differs from filename'),
    'a stem override is reported as a warning'
  );

  const card = await DnD.Character.get('my.card');
  await DnD.Character.save({ ...card, name: 'Dotted Edited' });
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['my.card']);
  assert.deepEqual(backend.items.map((entry) => entry.id).sort(), ['my.card', 'my_card'], 'no duplicate file');
  assert.equal(backend.items.find((entry) => entry.id === 'my.card').item.name, 'Dotted Edited');

  await DnD.Character.remove('my.card');
  assert.deepEqual(callsOf(backend, 'remove').map((call) => call[1]), ['my.card']);
  assert.deepEqual(backend.items.map((entry) => entry.id), ['my_card']);
  assert.deepEqual([...DnD.Character.list()].map((item) => item.id), ['my_card']);
});

test('character: an untimestamped legacy card never overwrites a newer file', async () => {
  const backend = fakeBackend({
    items: [{ id: 'kael-thorn', item: { ...sampleCard({ name: 'File Copy' }), id: 'kael-thorn', updatedAt: '2020-01-01T00:00:00.000Z' } }]
  });
  const { DnD } = loadCharacter({
    backend,
    legacy: [{ ...sampleCard({ name: 'Legacy Copy' }), id: 'kael-thorn' }]
  });
  await DnD.Character.init();
  assert.deepEqual(callsOf(backend, 'put'), []);
  assert.equal(backend.items.length, 1);
  assert.equal(backend.items[0].item.name, 'File Copy');
  assert.equal(DnD.Character.list()[0].name, 'File Copy');
  assert.equal(backend.initialized, true);
});

test('character: a truncated uninitialized library refuses to migrate', async () => {
  const backend = fakeBackend({
    truncated: true,
    items: [{ id: 'file-a', item: { ...sampleCard({ name: 'File A' }), id: 'file-a' } }]
  });
  const { DnD } = loadCharacter({ backend, legacy: [sampleCard()] });
  await DnD.Character.init();
  const info = DnD.Character.info();
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /500|截断/);
  assert.equal(DnD.Character.list().length, 0);
  assert.deepEqual(callsOf(backend, 'put'), [], 'no writes while the list is truncated');
  assert.deepEqual(callsOf(backend, 'init'), [], 'no marker while the list is truncated');
});
