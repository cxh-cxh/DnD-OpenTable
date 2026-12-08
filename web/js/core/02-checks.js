// Slice: ruleset-aware checks (d20 vs DC, d100 roll-under). Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function checkRulesetFor(game) {
    const pack = rulesetFor(game);
    return { pack, config: pack?.check || {} };
  }

  function checkNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function checkDC(config, options) {
    const opts = options || {};
    const explicit = checkNumber(opts.dc);
    if (explicit != null) return Math.max(1, Math.trunc(explicit));
    const difficulty = opts.difficulty;
    if (difficulty === null || difficulty === undefined || difficulty === '') return null;
    const numeric = checkNumber(difficulty);
    if (numeric != null) return Math.max(1, Math.trunc(numeric));
    const tier = config?.difficulty?.[String(difficulty).toLowerCase()];
    const value = checkNumber(tier);
    return value == null ? null : Math.max(1, Math.trunc(value));
  }

  function checkAbilityScore(ch, key) {
    const clean = String(key || '').toLowerCase();
    if (!clean) return null;
    if (ch?.attributes && ch.attributes[clean] != null) return checkNumber(ch.attributes[clean]);
    if (ch?.abilities && ch.abilities[clean] != null) return checkNumber(ch.abilities[clean]);
    return null;
  }

  function checkModifier(ch, options) {
    const opts = options || {};
    const config = opts.config || {};
    if (opts.save) return characterSaveBonus(ch, opts.save);
    if (opts.skill) return characterSkillBonus(ch, opts.skill);
    if (opts.attribute) {
      const score = checkAbilityScore(ch, opts.attribute);
      if (score == null) return 0;
      const kind = String(config.attributeModifier || 'ability').toLowerCase();
      if (kind === 'value' || kind === 'score') return score;
      return abilityMod(score);
    }
    return 0;
  }

  function checkD100Target(ch, options) {
    const opts = options || {};
    const explicit = checkNumber(opts.target);
    if (explicit != null) return explicit;
    const skill = String(opts.skill || '').toLowerCase();
    if (skill && ch?.skills && ch.skills[skill] != null) return checkNumber(ch.skills[skill]);
    const attribute = String(opts.attribute || '').toLowerCase();
    if (attribute) {
      if (ch?.attributes && ch.attributes[attribute] != null) return checkNumber(ch.attributes[attribute]);
      if (ch?.abilities && ch.abilities[attribute] != null) return checkNumber(ch.abilities[attribute]);
    }
    if (skill && ch?.abilities) {
      // Legacy cards without a numeric skill map: if the skill is marked as
      // proficient, treat the matching attribute as the roll-under target.
      const key = SKILL_ABILITIES[skill];
      if (key && (ch.proficiency?.skills || []).map((s) => String(s).toLowerCase()).includes(skill)) {
        return checkNumber(ch.abilities[key]);
      }
    }
    return null;
  }

  function checkD100Multiplier(config, difficulty) {
    if (difficulty === null || difficulty === undefined || difficulty === '') return 1;
    const numeric = checkNumber(difficulty);
    if (numeric != null) return numeric > 0 ? numeric : 1;
    const key = String(difficulty).toLowerCase();
    const value = checkNumber(config?.difficulty?.[key]);
    return value != null && value > 0 ? value : 1;
  }

  function checkD100Label(total, effective, critical) {
    if (critical === 'critical-success') return '大成功';
    if (critical === 'critical-failure') return '大失败';
    return total <= effective ? '成功' : '失败';
  }

  // Resolve one ruleset check. `options.rng` is for tests and deterministic
  // replays; normal calls use Web Crypto through rollDice().
  function resolveCheck(game, ch, options) {
    const opts = options || {};
    const { pack, config } = checkRulesetFor(game);
    const kind = String(config.kind || 'd20_vs_dc');
    const reason = opts.reason || 'check';
    const mode = opts.mode === 'advantage' || opts.mode === 'adv'
      ? 'advantage'
      : opts.mode === 'disadvantage' || opts.mode === 'dis'
        ? 'disadvantage'
        : null;

    if (kind === 'd100_under') {
      const target = checkD100Target(ch, opts);
      if (target == null) throw new Error('d100 check requires a numeric target, skill or attribute');
      const multiplier = checkD100Multiplier(config, opts.difficulty);
      const effectiveTarget = Math.max(1, Math.round(target * multiplier));
      const record = rollDice(config.dice || '1d100', {
        reason,
        count: mode ? 2 : 1,
        secret: opts.secret,
        rng: opts.rng
      });
      const totals = record.results.map((result) => intOr(result.total, 0));
      const total = mode === 'advantage' ? Math.min(...totals) : mode === 'disadvantage' ? Math.max(...totals) : totals[0];
      const low = checkNumber(config.critical?.low) ?? 1;
      const high = checkNumber(config.critical?.high) ?? 96;
      const critical = total <= low ? 'critical-success' : total >= high ? 'critical-failure' : '';
      const success = critical === 'critical-success' ? true : critical === 'critical-failure' ? false : total <= effectiveTarget;
      return {
        kind,
        rulesetId: pack.id,
        record,
        result: { total },
        total,
        target,
        effectiveTarget,
        multiplier,
        success,
        critical,
        label: checkD100Label(total, effectiveTarget, critical),
        expression: config.dice || '1d100'
      };
    }

    if (kind === 'd20_vs_dc') {
      const modifier = checkModifier(ch, { ...opts, config });
      const expression = `${config.dice || '1d20'}${signed(modifier)}`;
      const dc = checkDC(config, opts);
      const record = rollDice(expression, {
        reason,
        mode,
        dc,
        secret: opts.secret,
        rng: opts.rng
      });
      const result = record.results[0];
      const outcome = rollOutcome(record, result);
      return {
        kind,
        rulesetId: pack.id,
        record,
        result,
        total: result.total,
        modifier,
        dc,
        success: outcome.key === 'success' || outcome.key === 'critical-success',
        critical: outcome.key,
        label: outcome.label,
        expression
      };
    }

    throw new Error(`unsupported ruleset check kind: ${kind}`);
  }

  function checkResultText(check) {
    if (!check) return '';
    if (check.kind === 'd100_under') {
      const percent = check.multiplier === 1 ? '' : `（${check.target} × ${check.multiplier}）`;
      return `目标 ${check.effectiveTarget}${percent} · ${check.label}`;
    }
    if (check.dc != null) return `DC ${check.dc} · ${check.label}`;
    return check.label || '';
  }
