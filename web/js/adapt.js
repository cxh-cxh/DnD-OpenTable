/*
 * DnD Open Table — third level: scenario/party adaptation.
 * MIT License. No dependencies.
 *
 * The adaptation expert evaluates whether a set of character cards fits a
 * scenario and whether the party composition works. It can also create a new,
 * scenario-adapted version of one character. The app enforces the hard rule:
 * exactly one player-controlled character per party.
 *
 * Security: the adaptation expert receives only player-visible scenario data
 * (never dm/ files or campaign state) plus the selected character cards. It
 * never receives API configuration or keys.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const SEVERITIES = ['blocker', 'warning', 'info'];
  const VERDICTS = ['good', 'warning', 'blocked'];
  const ADVICE_KINDS = ['level', 'class', 'role', 'size', 'tone', 'controller', 'other'];
  const MAX_TEAM = 12;

  const str = DnD.str;
  const oneLine = DnD.oneLine;
  const clamp = DnD.clamp;
  const extractTag = DnD.extractTag;

  function parseObject(text) {
    return DnD.parseJsonObject(text, '没有找到合法的适配 JSON。');
  }

  function normalizeIssue(raw) {
    const i = raw || {};
    return {
      characterId: oneLine(i.characterId || i.character_id || i.id, 120),
      severity: SEVERITIES.includes(i.severity) ? i.severity : 'warning',
      title: oneLine(i.title || i.name, 160) || '适配问题',
      detail: str(i.detail || i.description, 2400),
      fixHint: str(i.fixHint || i.fix_hint || i.suggestion, 1200)
    };
  }

  function normalizeAdvice(raw) {
    const a = raw || {};
    return {
      kind: ADVICE_KINDS.includes(a.kind) ? a.kind : 'other',
      severity: SEVERITIES.includes(a.severity) ? a.severity : 'info',
      title: oneLine(a.title || a.name, 160) || '队伍建议',
      detail: str(a.detail || a.description, 2400)
    };
  }

  function normalizeEvaluation(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const score = clamp(DnD.intOr(r.score, 60), 0, 100);
    const verdict = VERDICTS.includes(r.verdict)
      ? r.verdict
      : score >= 80 ? 'good' : score >= 55 ? 'warning' : 'blocked';
    const issues = (Array.isArray(r.issues) ? r.issues : []).slice(0, 40).map(normalizeIssue)
      .filter((i) => i.detail || i.title !== '适配问题');
    const partyAdvice = (Array.isArray(r.partyAdvice || r.party_advice) ? (r.partyAdvice || r.party_advice) : [])
      .slice(0, 30).map(normalizeAdvice)
      .filter((a) => a.detail || a.title !== '队伍建议');
    return {
      score,
      verdict,
      summary: str(r.summary, 4000),
      issues,
      partyAdvice,
      forceStartRisk: str(r.forceStartRisk || r.force_start_risk, 2400)
    };
  }

  function parseEvaluation(text) {
    const block = extractTag(text, 'fitting_json');
    if (!block) {
      if (/"score"\s*:/.test(String(text || ''))) return normalizeEvaluation(parseObject(text));
      throw new Error('适配专家没有输出 <fitting_json>。');
    }
    return normalizeEvaluation(parseObject(block));
  }

  function characterBrief(raw) {
    const c = DnD.Character.normalize(raw);
    const pack = DnD.Ruleset.get(c.rulesetId) || DnD.Ruleset.default();
    return {
      id: c.id,
      name: c.name,
      rulesetId: pack.id,
      rulesetName: pack.name,
      attributes: c.attributes,
      resources: c.resources,
      skillValues: c.skills,
      race: c.race,
      class: c.class,
      subclass: c.subclass,
      level: c.level,
      background: c.background,
      alignment: c.alignment,
      concept: c.card.concept,
      tags: c.card.tags,
      abilities: c.abilities,
      ac: c.combat.ac,
      hp: { max: c.combat.hp.max, current: c.combat.hp.current },
      speed: c.combat.speed,
      saves: c.proficiency.saves,
      skills: c.proficiency.skills,
      attacks: (c.attacks || []).slice(0, 12).map((a) => `${a.name} ${DnD.signed(a.bonus)} ${a.damage}`),
      attacksSource: (c.inventory || []).some((item) => item.slot === 'weapon' && item.equipped) ? 'equipped-weapons' : 'legacy-attacks',
      weaponProfiles: DnD.characterAttackProfiles(c),
      spells: {
        ability: c.spells.ability,
        cantrips: c.spells.cantrips,
        known: c.spells.known,
        slots: c.spells.slots
      },
      features: (c.features || []).slice(0, 12),
      inventory: (c.inventory || []).slice(0, 24).map((item) => ({
        name: item.name,
        tags: item.tags,
        slot: item.slot,
        equipped: item.equipped,
        weaponType: item.weaponType,
        damage: item.damage,
        damageType: item.damageType,
        weaponProperties: item.weaponProperties,
        range: item.range,
        requirements: item.requirements,
        effects: item.effects,
        description: str(item.description, 500),
        updates: (item.updates || []).slice(0, 10).map((update) => ({ kind: update.kind, text: str(update.text, 400) }))
      })),
      personality: c.personality,
      notes: str(c.notes, 1600),
      scenarioTitle: c.card.scenarioTitle
    };
  }

  function teamBrief(team) {
    return (Array.isArray(team) ? team : []).slice(0, MAX_TEAM).map((entry) => ({
      controller: ['human', 'ai', 'dm'].includes(entry?.controller) ? entry.controller : 'ai',
      character: characterBrief(entry?.card)
    }));
  }

  function controllerStatus(team) {
    const list = Array.isArray(team) ? team : [];
    const humans = list.filter((entry) => entry?.controller === 'human');
    const problems = [];
    if (!list.length) problems.push('队伍里还没有角色。');
    if (humans.length === 0) problems.push('必须指定 1 名玩家控制的角色。');
    if (humans.length > 1) problems.push(`目前有 ${humans.length} 名玩家控制角色；必须有且仅有 1 名。`);
    return {
      ok: list.length > 0 && humans.length === 1,
      total: list.length,
      humanCount: humans.length,
      humanId: humans[0]?.card?.id || '',
      problems
    };
  }

  function parsePartyRange(text) {
    const nums = String(text || '').match(/\d+/g)?.map(Number) || [];
    if (!nums.length) return { min: 1, max: 8 };
    const min = Math.max(1, nums[0]);
    const max = Math.max(min, nums[1] || nums[0]);
    return { min, max };
  }

  function localAdvice(rawScenario, team) {
    const scenario = rawScenario || {};
    const list = (Array.isArray(team) ? team : []).slice(0, MAX_TEAM);
    const issues = [];
    const partyAdvice = [];
    const status = controllerStatus(list);
    if (!status.ok) {
      partyAdvice.push({
        kind: 'controller',
        severity: 'warning',
        title: '主控角色数量',
        detail: status.problems.join(' ')
      });
    }
    const min = DnD.clamp(DnD.intOr(scenario.level?.min, 1), 1, 20);
    const max = DnD.clamp(DnD.intOr(scenario.level?.max, min), min, 20);
    const scenarioRuleset = DnD.Ruleset.get(scenario.rulesetId) || DnD.Ruleset.default();
    const usesLevels = (scenarioRuleset.progression?.mode || (scenarioRuleset.id === 'dnd5e' ? 'xp_levels' : 'none')) === 'xp_levels';
    for (const entry of list) {
      const card = DnD.Character.normalize(entry.card);
      const cardRuleset = DnD.Ruleset.get(card.rulesetId) || DnD.Ruleset.default();
      if (cardRuleset.id !== scenarioRuleset.id) {
        issues.push({
          characterId: card.id,
          severity: 'blocker',
          title: '规则包不匹配',
          detail: `${card.name} 使用「${cardRuleset.name}」，剧本使用「${scenarioRuleset.name}」。`,
          fixHint: '让适配专家创建目标规则包的适配版，或换一张同规则包角色卡。'
        });
      } else if (usesLevels && (card.level < min || card.level > max)) {
        issues.push({
          characterId: card.id,
          severity: 'warning',
          title: '等级与剧本范围不符',
          detail: `${card.name} 是 ${card.level} 级，剧本建议 ${min}–${max} 级。`,
          fixHint: '可以让适配专家创建一张等级合适的适配版，或接受难度偏差。'
        });
      }
    }
    const range = parsePartyRange(scenario.players);
    if (list.length < range.min) {
      partyAdvice.push({
        kind: 'size',
        severity: 'warning',
        title: '队伍人数偏少',
        detail: `剧本建议 ${range.min}–${range.max} 人，当前只有 ${list.length} 名角色。可以添加 AI 队友或 DM 同伴。`
      });
    } else if (list.length > range.max) {
      partyAdvice.push({
        kind: 'size',
        severity: 'warning',
        title: '队伍人数偏多',
        detail: `剧本建议 ${range.min}–${range.max} 人，当前有 ${list.length} 名角色。`
      });
    }
    const classes = list.map((entry) => String(DnD.Character.normalize(entry.card).class || '').toLowerCase());
    const healers = ['cleric', 'druid', 'bard', 'paladin'];
    if (!classes.some((c) => healers.includes(c))) {
      partyAdvice.push({
        kind: 'role',
        severity: 'info',
        title: '缺少治疗角色',
        detail: '队伍里没有明显的治疗职业；可以用药水、休息规则或 AI/DM 同伴补足。'
      });
    }
    const front = ['barbarian', 'fighter', 'paladin', 'monk'];
    const hasFront = list.some((entry) => {
      const card = DnD.Character.normalize(entry.card);
      return front.includes(String(card.class).toLowerCase()) || card.combat.ac >= 16;
    });
    if (!hasFront) {
      partyAdvice.push({
        kind: 'role',
        severity: 'info',
        title: '缺少前排',
        detail: '没有人明显适合吸收伤害；战斗遭遇需要更注意站位和撤退路线。'
      });
    }
    const skills = list.flatMap((entry) => DnD.Character.normalize(entry.card).proficiency.skills || []);
    if (!skills.some((s) => ['perception', 'investigation', 'insight'].includes(s))) {
      partyAdvice.push({
        kind: 'role',
        severity: 'info',
        title: '缺少调查技能',
        detail: '没有角色熟练察觉/调查/洞悉；调查型剧本可能需要调整线索呈现方式。'
      });
    }
    if (list.length === 1) {
      partyAdvice.push({
        kind: 'controller',
        severity: 'info',
        title: '单人队伍',
        detail: '目前只有主控角色。可以添加 AI 队友或 DM 同伴，或者让 DM 调整遭遇难度。'
      });
    }
    return { issues, partyAdvice };
  }

  function systemPrompt() {
    return [
      '# 角色：适配专家 agent',
      '',
      '你是 DnD Open Table 的第三级：开始新战役 / 适配专家。你的任务是评估“剧本 + 角色卡 + 控制者”是否适合一起开局，并在玩家要求时创建一个适配剧本的新角色。你不运行游戏、不写剧本秘密、不接触 API 配置或密钥。',
      '',
      '## 可见信息',
      '- 你只会收到玩家可见的剧本信息：标题、前提、基调、等级范围、人数、开场和 players/ 手札。',
      '- 你永远看不到 dm/ 秘密、战役进度、其他存档或 API 配置。不要编造这些内容。',
      '- 角色卡是玩家资产；不要修改控制者，也不要替玩家操作。',
      '',
      '## 硬性规则',
      '1. 队伍必须有且仅有 1 名玩家控制（human）角色；AI 和 DM 同伴可以有 0 到多名。这个规则由应用强制执行，你只评估，不要试图改变。',
      '2. 评估时代入剧本的世界观、时代、社会规范和基调。现代/科幻角色不应直接出现在中古奇幻剧本；如果角色核心概念可以改写，给 warning + 适配建议，不能改写则给 blocker。',
      '3. 检查等级范围、职业/定位平衡、队伍人数、调查与治疗能力、控制者构成、角色动机与剧本钩子的冲突。先看剧本的 `rulesetId` 和规则包属性/资源；不要假设所有剧本都是 D&D 5e。',
      '4. 不要因为“玩家想玩”而隐瞒 blocker；但要区分硬冲突（blocker）和可调整的偏差（warning/info）。',
      '5. 只输出要求的 JSON 块，不要解释、不要 Markdown 代码围栏、不要第二个 JSON。',
      '',
      '## 评估输出：<fitting_json>',
      JSON.stringify({
        score: 0,
        verdict: 'good | warning | blocked',
        summary: '2–4 句总体评价',
        issues: [{
          characterId: '角色卡 id；队伍级问题留空',
          severity: 'blocker | warning | info',
          title: '问题标题',
          detail: '具体冲突与影响',
          fixHint: '可以怎么改'
        }],
        partyAdvice: [{
          kind: 'level | class | role | size | tone | controller | other',
          severity: 'warning | info',
          title: '建议标题',
          detail: '具体建议'
        }],
        forceStartRisk: '如果玩家强行开局，最可能出现的 1–3 个问题'
      }, null, 2),
      '</fitting_json>',
      '',
      '- score 0–100：80+ good，55–79 warning，0–54 blocked。',
      '- issues 必须尽量绑定 characterId；队伍级问题 characterId 留空。',
      '- forceStartRisk 只在存在 warning/blocker 时填写。',
      '',
      '## 角色适配输出：<character_json>',
      '当玩家要求“让 agent 适配这个角色”时，基于原卡创建一个新的、适配当前剧本的完整角色卡。原卡不会被覆盖；你输出的是新卡。',
      '如果剧本规则包不是 dnd5e，不要生成下面的六项 abilities/level/spells/proficiency；改用 attributes/resources/skills，并遵循 <ruleset> 的字段。',
      '- 保留角色的核心身份、性格和玩家选择；只改与剧本冲突的部分。',
      '- 如果时代/文化冲突，优先重新解释（例如把“黑客”改写成“宫廷密探/符文抄写员”），不要照搬现代科技。',
      '- 尽量把等级调整到剧本建议范围；调整背景、语言、背包物品、动机、名字/头衔和剧情钩子。',
      '- 不要写战役进度、DM 秘密、其他角色秘密或控制者。',
      '- 输出完整 <character_json>，字段必须能在 D&D 5e 下运行：',
      JSON.stringify({
        name: '角色名',
        race: 'Human',
        class: 'Fighter',
        subclass: '',
        level: 1,
        background: '背景',
        alignment: 'True Neutral',
        abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
        proficiency: { saves: ['str', 'con'], skills: ['athletics', 'perception'], expertise: [], tools: [], languages: ['Common'] },
        combat: { ac: 16, speed: 30, hp: { current: 11, max: 11, temp: 0 }, hitDice: { total: '1d10', remaining: 1 } },
        inventory: [
          { name: 'Longsword', tags: ['武器', '近战'], slot: 'weapon', equipped: true, weaponType: 'longsword', damage: '1d8', damageType: 'slashing', weaponProperties: ['versatile'], range: 'melee', description: '标准长剑。' },
          { name: 'Potion of Healing', tags: ['消耗品', '治疗'], heal: '2d4+2', description: '恢复 2d4+2 HP。' }
        ],
        features: ['Second Wind'],
        spells: { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
        personality: { traits: '', ideals: '', bonds: '', flaws: '' },
        notes: '外观、习惯、剧情钩子',
        card: { mode: 'scenario', concept: '一句话概念', tags: [], scenarioId: '剧本 id', scenarioTitle: '剧本名' }
      }, null, 2),
      '',
      '技能与豁免使用小写英文键（athletics, perception, sleight of hand, str, dex 等）。'
    ].join('\n');
  }

  function scenarioBlock(raw) {
    return [
      '<scenario_context>',
      JSON.stringify(DnD.Character.playerContext(raw), null, 2),
      '</scenario_context>'
    ].join('\n');
  }

  function evaluationPrompt(input) {
    const o = input || {};
    const team = teamBrief(o.team);
    const pack = DnD.Ruleset.get(o.scenario?.rulesetId) || DnD.Ruleset.default();
    return [
      '# 任务：评估剧本与队伍适配度',
      '',
      scenarioBlock(o.scenario),
      '',
      '<ruleset>',
      JSON.stringify({
        id: pack.id,
        name: pack.name,
        attributes: pack.attributes,
        resources: pack.resources,
        skills: Object.keys(pack.skills || {})
      }, null, 2),
      '</ruleset>',
      '',
      '队伍（控制者 + 角色卡摘要）：',
      '<team>',
      JSON.stringify(team, null, 2),
      '</team>',
      '',
      '评估要求：',
      '- 只使用上面的玩家可见剧本信息和角色卡；不要假设或编造 dm/ 秘密。',
      '- 逐一检查角色与剧本的时代/世界观/社会规范/基调是否冲突。',
      '- 检查等级与剧本范围、队伍人数与剧本建议人数、职业和定位平衡、治疗/前排/调查能力。',
      '- 检查角色动机、背景、名字、背包物品和剧情钩子是否与前提冲突。',
      '- 检查控制者构成：必须有且仅有 1 名 human；AI/DM 同伴数量可以建议，但不要修改。',
      '- 现代/科幻角色若不能合理改写，标记 blocker；能改写则 warning 并给 fixHint。',
      '- 不要因为队伍“能打”就忽略剧情/世界观的硬冲突。',
      '',
      '输出一个 <fitting_json>...</fitting_json>，不要输出其他内容。'
    ].join('\n');
  }

  function adaptationPrompt(input) {
    const o = input || {};
    const character = DnD.Character.normalize(o.character);
    const issues = (Array.isArray(o.issues) ? o.issues : []).map((i) => ({
      severity: i.severity || 'warning',
      title: i.title || '',
      detail: i.detail || '',
      fixHint: i.fixHint || ''
    }));
    return [
      '# 任务：把角色适配到剧本，并创建一张新角色卡',
      '',
      '原角色卡不会被覆盖；请基于它创建一个新的、适配当前剧本的完整角色卡。',
      '',
      scenarioBlock(o.scenario),
      '',
      '<current_character>',
      JSON.stringify(character, null, 2),
      '</current_character>',
      '',
      '已知适配问题：',
      '<fit_issues>',
      JSON.stringify(issues, null, 2),
      '</fit_issues>',
      '',
      '要求：',
      '- 保留核心身份、性格和玩家选择；只改与剧本冲突的部分。',
      '- 优先重新解释时代/文化冲突（例如把现代职业改写为同功能的奇幻职业），不要照搬现代科技。',
      '- 等级尽量落在剧本建议范围内；调整背景、语言、背包物品、动机和剧情钩子。',
      '- 保留原卡的 progression；如果原卡没有升级路线，生成 2–20 级（至少覆盖剧本等级上限 + 1）的完整升级路线。不要删除已有条目，也不要只留空对象。',
      '- 背包物品写 name、tags、简短 description；武器写 slot:weapon、equipped、weaponType、damage、damageType、weaponProperties、range；护甲/盾牌写 slot 和 equipped，AC 数值由 DM 结算。不要写 attacks 或 tier（tier 是 DM 内部信息）。信息物品把内容放在 description，且必须自包含；地图用符号+图例+路线。与现代科技冲突的物品改写为同功能的奇幻等价物。',
      '- 原卡信息物品的 updates（推断/确认/传闻/更正）必须保留；不要把补充记录合并掉或丢失。',
      '- 如果原名/称号明显不符合世界观，可以调整，并在 notes 中说明与原名/原卡的关系。',
      '- 不写战役进度、DM 秘密、其他角色秘密或控制者。',
      '- 数值必须能在 D&D 5e 下运行。',
      '- 只输出完整的 <character_json>...</character_json>，不要解释。'
    ].join('\n');
  }

  function repairPrompt(problems, current) {
    return [
      '你刚才输出的适配角色卡没有通过校验：',
      ...(Array.isArray(problems) ? problems : []).map((p) => `- ${p}`),
      '',
      '需要修正的当前版本：',
      '<character_to_repair>',
      JSON.stringify(DnD.Character.normalize(current), null, 2),
      '</character_to_repair>',
      '',
      '请只输出修正后的完整 <character_json>...</character_json>，不要解释。'
    ].join('\n');
  }

  function parseAdapted(text) {
    return DnD.Character.parseJson(text);
  }

  function progressionProblem(rawCard) {
    const card = DnD.Character.normalize(rawCard);
    const ruleset = DnD.Ruleset.get(card.rulesetId) || DnD.Ruleset.default();
    const mode = ruleset.progression?.mode || (ruleset.id === 'dnd5e' ? 'xp_levels' : 'none');
    if (mode !== 'xp_levels') return '';
    const level = clamp(DnD.intOr(card.level, 1), 1, 20);
    const maxLevel = clamp(DnD.intOr(ruleset.progression?.maxLevel, 20), 1, 20);
    if (level >= maxLevel) return '';
    if (card.progression[String(level + 1)]) return '';
    return `角色《${card.name}》缺少升到 ${level + 1} 级的升级路线（progression）；请先用角色专家补充升级路线。`;
  }

  // The repair workshop must also fix a missing next-level route, not only the
  // structural problems Character.validate reports.
  function adaptationProblems(rawCard) {
    const check = DnD.Character.validate(rawCard);
    const problem = progressionProblem(rawCard);
    if (!problem) return check;
    return { ...check, ok: false, problems: [...check.problems, problem] };
  }

  function readiness(rawScenario, team) {
    const scenario = DnD.Scenario.normalize(rawScenario);
    const scenarioRuleset = DnD.Ruleset.get(scenario.rulesetId) || DnD.Ruleset.default();
    const problems = [];
    if (!scenario.sessionPlan.length) {
      problems.push(`剧本《${scenario.title}》缺少 sessionPlan；请让剧本专家补充分场计划（sessionPlan）。`);
    }
    for (const entry of (Array.isArray(team) ? team : [])) {
      const card = DnD.Character.normalize(entry?.card);
      const cardRuleset = DnD.Ruleset.get(card.rulesetId) || DnD.Ruleset.default();
      if (cardRuleset.id !== scenarioRuleset.id) {
        problems.push(`角色《${card.name}》使用「${cardRuleset.name}」，剧本使用「${scenarioRuleset.name}」；请先做适配转换。`);
        continue;
      }
      const problem = progressionProblem(card);
      if (problem) problems.push(problem);
    }
    return { ok: problems.length === 0, problems };
  }

  function toGame(rawScenario, team, options) {
    const opts = options || {};
    const scenario = DnD.Scenario.normalize(rawScenario);
    const scenarioRulesetId = DnD.Ruleset.normalizeId(scenario.rulesetId);
    for (const entry of (Array.isArray(team) ? team : []).slice(0, MAX_TEAM)) {
      const card = DnD.Character.normalize(entry?.card);
      if (DnD.Ruleset.normalizeId(card.rulesetId) !== scenarioRulesetId) {
        throw new Error(`角色《${card.name}》的规则包与剧本不一致；请先做适配转换。`);
      }
    }
    const game = DnD.Scenario.toGame(scenario);
    game.worldviewId = DnD.Worldview.normalizeId(opts.worldviewId || scenario.worldviewId || game.worldviewId);
    game.state.campaign.worldviewId = game.worldviewId;
    if (game.rulesetId !== scenarioRulesetId) {
      throw new Error(`游戏规则包 ${game.rulesetId} 与剧本 ${scenarioRulesetId} 不一致`);
    }
    const attached = [];
    for (const entry of (Array.isArray(team) ? team : []).slice(0, MAX_TEAM)) {
      const controller = ['human', 'ai', 'dm'].includes(entry?.controller) ? entry.controller : 'ai';
      const character = DnD.Character.attachToGame(game, entry.card, { controller });
      attached.push({ card: DnD.Character.normalize(entry.card), character, controller });
    }
    const human = attached.find((x) => x.controller === 'human');
    if (human) game.activeCharacterId = human.character.id;
    // Scenario-authored opening items are a system-level start rule:
    // `start.itemRecipients` selects the main human (default) or every character.
    DnD.Scenario.applyStartingItems(game, attached.map((entry) => entry.character), {
      humanId: human?.character.id
    });
    game.meta.source = 'adaptation';
    game.meta.adaptation = {
      score: DnD.clamp(DnD.intOr(opts.score, 0), 0, 100),
      verdict: VERDICTS.includes(opts.verdict) ? opts.verdict : '',
      forced: !!opts.forced,
      evaluatedAt: DnD.nowIso(),
      humanId: human?.character.id || '',
      characters: attached.map((x) => ({ id: x.character.id, controller: x.controller, sourceId: x.card.id }))
    };
    DnD.ensureThreads(game);
    DnD.setSurvivalEnabled(game, !!opts.survival);
    return game;
  }

  Object.assign(DnD, {
    Adapt: {
      SEVERITIES,
      VERDICTS,
      MAX_TEAM,
      systemPrompt,
      evaluationPrompt,
      adaptationPrompt,
      repairPrompt,
      parseEvaluation,
      parseAdapted,
      normalizeEvaluation,
      characterBrief,
      teamBrief,
      controllerStatus,
      localAdvice,
      progressionProblem,
      adaptationProblems,
      readiness,
      toGame
    }
  });
})(typeof window !== 'undefined' ? window : this);
