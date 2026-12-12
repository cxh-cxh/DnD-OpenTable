import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';
import { readPrompts, injectPrompts } from '../tools/prompts.mjs';
import { readRulesets } from '../tools/rulesets.mjs';
import { readCore } from '../tools/bundles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STABLE_HASH = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'prompt-stable.sha256'), 'utf8').trim();
const CONTENT = {
  files: {
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/PLAYER-RULES.md': '# Player Rules\nPLAYER_RULES'
  }
};

test('prompts: DM protocol comes from the built-in ruleset pack', () => {
  const { DnD } = loadCore();
  const prompts = readPrompts();
  const dnd5e = readRulesets().find((pack) => pack.id === 'dnd5e');
  assert.ok(dnd5e);
  assert.equal(DnD.DM_PROTOCOL, dnd5e.prompts.dm);
  assert.equal(DnD.WORLD_DM_PROTOCOL, prompts.get('world_dm_protocol'));
  assert.ok(dnd5e.prompts.dm.length > 1000);
});

test('prompts: both DM protocols fix the DnD medieval Western fantasy world style', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /DnD 风格的中古西幻背景/);
  assert.match(DnD.DM_PROTOCOL, /剧本没有覆盖/);
  assert.match(DnD.DM_PROTOCOL, /补全前先保持一致性/);
  assert.match(DnD.DM_PROTOCOL, /现代科技/);
  assert.match(DnD.DM_PROTOCOL, /事件重复自检/);
  assert.match(DnD.DM_PROTOCOL, /相似不等于同题材/);
  assert.match(DnD.DM_PROTOCOL, /障碍来源要多样/);
  assert.match(DnD.DM_PROTOCOL, /关键 NPC\/反派的目的/);
  assert.match(DnD.DM_PROTOCOL, /明确选择旁观\/等待/);
  assert.match(DnD.WORLD_DM_PROTOCOL, /DnD 风格的中古西幻背景/);
  assert.match(DnD.WORLD_DM_PROTOCOL, /现代科技/);
});

test('prompts: readPrompts normalizes line endings and trailing newline', () => {
  for (const [key, text] of readPrompts()) {
    assert.doesNotMatch(text, /\r/, key);
    assert.doesNotMatch(text, /\n$/, key);
  }
});

test('prompts: injectPrompts replaces known placeholders and rejects unknown ones', () => {
  const prompts = new Map([['demo', 'hello']]);
  assert.equal(injectPrompts('const X = __PROMPT_DEMO__;', prompts), 'const X = "hello";');
  assert.throws(
    () => injectPrompts('__PROMPT_MISSING__', prompts),
    /MISSING/
  );
});

test('prompts: core bundle has no unresolved placeholders', () => {
  assert.doesNotMatch(readCore(), /__PROMPT_[A-Z0-9_]+__/);
});

test('prompts: table talk designation guidance is DM-decided; direct-address fallback is app-side', () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const prompt = DnD.buildDMSystemPrompt({
    game: sampleGame(),
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval' },
    tableTalk: true
  });
  assert.match(prompt, /桌边交谈指定角色/);
  assert.match(prompt, /不要依赖系统的名字匹配/);
  assert.match(prompt, /ask_players/);
  assert.match(prompt, /新的点名\/请求要重新/);
  assert.match(prompt, /不能用旧回应替代新的同意/);
  assert.match(prompt, /不要在一个行动回合里用 `round open` 循环追问/);
  assert.match(prompt, /桌边交谈中的新点名\/新请求不受此限/);
  assert.match(prompt, /计划\/命令也要让 AI 表态/);
  assert.match(prompt, /下一回合\/等会\/待会你去做 X/);
  assert.match(prompt, /不要用“还没轮到你”代替回答/);
  assert.match(prompt, /另一名人类\/那个精灵\/队友/);
  assert.match(prompt, /不要把它和“人类玩家”混用/);
});

test('prompts: AI reactions in DM narration are not established continuity', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /连续性纠正/);
  assert.match(DnD.DM_PROTOCOL, /只有在其 SAY\/DO 气泡中出现才算已经发生/);
  assert.match(DnD.DM_PROTOCOL, /不构成事实/);
});

test('prompts: battle settlement ends before the next round opening', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /本轮结算后必须结束本回合/);
  assert.match(DnD.DM_PROTOCOL, /不要在同一回合 `round open` 下一轮/);
  assert.match(DnD.DM_PROTOCOL, /先 `roll_dice` 掷先攻/);
});

test('prompts: pre-battle ambush reuses the explore round', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /开战前的伏击/);
  assert.match(DnD.DM_PROTOCOL, /round open\(mode:"explore"\)/);
  assert.match(DnD.DM_PROTOCOL, /敌人不在本轮 participants 中/);
  assert.match(DnD.DM_PROTOCOL, /不再额外跳过敌人首轮/);
  assert.match(DnD.DM_PROTOCOL, /不是新的轮类型/);
});

test('prompts: spell slots are consumed with character set', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /施放有环法术时同步扣法术位/);
  assert.match(DnD.DM_PROTOCOL, /spells\.slots\.N/);
  assert.match(DnD.DM_PROTOCOL, /0 位不能施放/);
  assert.match(DnD.DM_PROTOCOL, /长休恢复时也要用 `character set`/);
});

test('prompts: healing items use the DM roll and inventory consume applies it', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /先用 `roll_dice` 掷出治疗量/);
  assert.match(DnD.DM_PROTOCOL, /系统只负责消耗并应用该数值（不代掷）/);
  assert.match(DnD.DM_PROTOCOL, /固定值 `heal` 可直接 consume/);
  assert.match(DnD.DM_PROTOCOL, /不要只 consume 不回血/);
  assert.match(DnD.DM_PROTOCOL, /不要再调用 `character heal` 重复结算/);
});

test('prompts: equipment uses structured fields and DM-only tiers', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /武器决定攻击方式/);
  assert.match(DnD.DM_PROTOCOL, /没有职业限制/);
  assert.match(DnD.DM_PROTOCOL, /preset_id/);
  assert.match(DnD.DM_PROTOCOL, /装备层级节奏/);
  assert.match(DnD.DM_PROTOCOL, /tier 只用于你的选择，不要报给玩家/);
});

test('prompts: combat strategy covers impossible actions and advantage', () => {
  const { DnD } = loadCore();
  assert.match(DnD.DM_PROTOCOL, /# 战斗策略/);
  assert.match(DnD.DM_PROTOCOL, /round reject/);
  assert.match(DnD.DM_PROTOCOL, /居高临下射击/);
  assert.match(DnD.DM_PROTOCOL, /刺击\/钝击对重甲/);
  assert.match(DnD.DM_PROTOCOL, /不叠加/);
});

test('prompts: stable prefix hash stays fixed', () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const prompt = DnD.buildDMSystemPrompt({
    game: sampleGame(),
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval' }
  });
  const [stable] = prompt.split(DnD.PROMPT_CACHE_MARKER);
  const hash = crypto.createHash('sha256').update(stable).digest('hex');
  assert.equal(hash, STABLE_HASH);
});
