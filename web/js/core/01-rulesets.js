// Slice: built-in ruleset registry and public interface. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  const RULESETS = Array.isArray(BUILTIN_RULESETS) ? BUILTIN_RULESETS.slice() : [];
  const RULESET_BY_ID = new Map(RULESETS.map((pack) => [pack.id, pack]));
  const DEFAULT_RULESET_ID = DEFAULT_RULESET.id;

  function normalizeRulesetId(value) {
    const id = String(value == null ? '' : value).trim().toLowerCase();
    return id || DEFAULT_RULESET_ID;
  }

  function rulesetList() {
    return RULESETS.slice();
  }

  function rulesetById(value) {
    return RULESET_BY_ID.get(normalizeRulesetId(value)) || null;
  }

  function defaultRuleset() {
    return RULESET_BY_ID.get(DEFAULT_RULESET_ID) || RULESETS[0];
  }

  // Resolve the pack for a game. Legacy games and cards without a ruleset id
  // use the default pack; an unknown id falls back to the default so old saves
  // keep loading, while callers that need strictness use assertRuleset().
  function rulesetFor(game) {
    const id = game?.rulesetId || game?.scenario?.rulesetId || game?.state?.campaign?.rulesetId;
    return rulesetById(id) || defaultRuleset();
  }

  function assertRuleset(value) {
    const pack = rulesetById(value);
    if (!pack) throw new Error(`unknown ruleset: ${normalizeRulesetId(value)}`);
    return pack;
  }

  function rulesetCompatible(a, b) {
    return normalizeRulesetId(a) === normalizeRulesetId(b);
  }

  // Runtime registration is for tests and future pack loading; built-in packs
  // are injected at build time. It never executes pack code.
  function rulesetRegister(raw) {
    if (!raw || typeof raw !== 'object' || !raw.id) throw new Error('ruleset register requires an id');
    if (!Array.isArray(raw.attributes) || !raw.attributes.length) {
      throw new Error(`ruleset ${raw.id} needs attributes[]`);
    }
    const pack = { ...raw, id: normalizeRulesetId(raw.id) };
    const index = RULESETS.findIndex((entry) => entry.id === pack.id);
    if (index >= 0) RULESETS[index] = pack;
    else RULESETS.push(pack);
    RULESET_BY_ID.set(pack.id, pack);
    return pack;
  }

  function rulesetPrompt(value, role) {
    const pack = rulesetById(value) || defaultRuleset();
    return pack?.prompts?.[role] || '';
  }

  function rulesetAgentBrief(value) {
    const pack = rulesetById(value) || defaultRuleset();
    return `规则包：${pack.name}（${pack.id} v${pack.version}）${pack.subtitle ? ` — ${pack.subtitle}` : ''}`;
  }

  DnD.Ruleset = {
    list: rulesetList,
    get: rulesetById,
    default: defaultRuleset,
    forGame: rulesetFor,
    normalizeId: normalizeRulesetId,
    assert: assertRuleset,
    compatible: rulesetCompatible,
    register: rulesetRegister,
    prompt: rulesetPrompt,
    agentBrief: rulesetAgentBrief
  };
