// Slice: 骰子解析、随机、结果判定. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  /* ------------------------------------------------------------------ */
  /* Dice                                                               */
  /* ------------------------------------------------------------------ */

  const MAX_TERMS = 20;
  const MAX_DICE = 100;
  const MAX_SIDES = 1000;

  function cryptoRandomInt(min, maxExclusive) {
    const range = maxExclusive - min;
    if (!Number.isFinite(range) || range <= 0) throw new Error('invalid random range');
    const c = global.crypto || globalThis.crypto;
    if (!c || typeof c.getRandomValues !== 'function') {
      throw new Error('Web Crypto is unavailable; cannot roll dice securely');
    }
    // Rejection sampling: no modulo bias.
    const limit = Math.floor(0x100000000 / range) * range;
    const buf = new Uint32Array(1);
    let value;
    do {
      c.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return min + (value % range);
  }

  function parseDiceExpression(expr) {
    const raw = String(expr == null ? '' : expr);
    const cleaned = raw.replace(/\s+/g, '').toLowerCase();
    if (!cleaned) throw new Error('empty dice expression');
    if (!/^[0-9d+\-khl]+$/.test(cleaned)) throw new Error(`invalid characters in "${raw}"`);

    const terms = [];
    let i = 0;
    let sign = 1;
    let expectTerm = true;

    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (ch === '+' || ch === '-') {
        if (expectTerm && terms.length > 0) throw new Error(`unexpected "${ch}" near "${cleaned.slice(i)}"`);
        sign = ch === '-' ? -1 : 1;
        i++;
        expectTerm = true;
        continue;
      }
      if (!expectTerm) throw new Error(`missing + or - before "${cleaned.slice(i)}"`);

      const rest = cleaned.slice(i);
      const flat = /^(\d+)(?=$|[+-])/.exec(rest);
      if (flat) {
        terms.push({ kind: 'flat', sign, value: Number(flat[1]) });
        i += flat[1].length;
        expectTerm = false;
        continue;
      }

      const dice = /^(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?(?=$|[+-])/.exec(rest);
      if (!dice) throw new Error(`cannot parse "${raw}" near "${rest}"`);
      const count = dice[1] === '' ? 1 : Number(dice[1]);
      const sides = Number(dice[2]);
      let keep = null;
      if (dice[3]) {
        const mode = dice[3];
        const n = Number(dice[4]);
        if (n < 1 || n > count) throw new Error(`keep/drop count out of range in "${rest}"`);
        keep = mode === 'kh'
          ? { mode: 'kh', n }
          : mode === 'kl'
            ? { mode: 'kl', n }
            : mode === 'dl'
              ? { mode: 'kh', n: count - n }
              : { mode: 'kl', n: count - n };
        if (keep.n < 1) throw new Error(`cannot drop every die in "${rest}"`);
      }
      if (count < 1 || count > MAX_DICE) throw new Error(`dice count must be 1..${MAX_DICE}`);
      if (sides < 2 || sides > MAX_SIDES) throw new Error(`die sides must be 2..${MAX_SIDES}`);
      terms.push({ kind: 'dice', sign, count, sides, keep });
      i += dice[0].length;
      expectTerm = false;
    }

    if (expectTerm) throw new Error(`incomplete dice expression "${raw}"`);
    if (terms.length === 0) throw new Error('empty dice expression');
    if (terms.length > MAX_TERMS) throw new Error(`too many terms (max ${MAX_TERMS})`);
    for (let idx = 0; idx < terms.length; idx++) {
      const t = terms[idx];
      if (t.kind === 'dice' && t.keep) {
        const next = terms[idx + 1];
        if (next && next.kind === 'dice') throw new Error('kh/kl is only supported on the last dice group of a term');
      }
    }
    return terms;
  }

  function rollOnce(terms, mode, rng) {
    const d20Terms = terms.filter((t) => t.kind === 'dice' && t.sides === 20 && t.count === 1 && !t.keep);
    if (mode && d20Terms.length !== 1) {
      throw new Error('advantage/disadvantage requires exactly one d20 term');
    }

    const parts = [];
    let total = 0;
    let nat20 = false;
    let nat1 = false;

    for (const term of terms) {
      if (term.kind === 'flat') {
        total += term.sign * term.value;
        parts.push({ kind: 'flat', sign: term.sign, value: term.value });
        continue;
      }

      const isSingleD20 = term.sides === 20 && term.count === 1 && !term.keep;
      let rolls;
      if (mode && isSingleD20) {
        rolls = [rng(1, 21), rng(1, 21)];
      } else {
        rolls = Array.from({ length: term.count }, () => rng(1, term.sides + 1));
      }

      let kept;
      if (term.keep) {
        const sorted = [...rolls].sort((a, b) => a - b);
        kept = term.keep.mode === 'kh' ? sorted.slice(-term.keep.n) : sorted.slice(0, term.keep.n);
      } else if (mode && isSingleD20) {
        kept = [mode === 'advantage' ? Math.max(...rolls) : Math.min(...rolls)];
      } else {
        kept = rolls;
      }

      if (isSingleD20) {
        if (kept[0] === 20) nat20 = true;
        if (kept[0] === 1) nat1 = true;
      }

      const subtotal = kept.reduce((a, b) => a + b, 0);
      total += term.sign * subtotal;
      parts.push({
        kind: 'dice',
        sign: term.sign,
        count: term.count,
        sides: term.sides,
        keep: term.keep,
        rolls,
        kept,
        subtotal
      });
    }

    return { parts, total, nat20, nat1 };
  }

  function rollDice(expression, options) {
    const opts = options || {};
    const terms = parseDiceExpression(expression);
    const mode = opts.mode === 'advantage' || opts.mode === 'adv'
      ? 'advantage'
      : opts.mode === 'disadvantage' || opts.mode === 'dis'
        ? 'disadvantage'
        : null;
    const count = intOr(opts.count, 1);
    if (count < 1 || count > 20) throw new Error('count must be an integer between 1 and 20');
    const rng = typeof opts.rng === 'function' ? opts.rng : cryptoRandomInt;
    const results = Array.from({ length: count }, () => rollOnce(terms, mode, rng));
    return {
      id: uuid(),
      ts: nowIso(),
      expression: String(expression),
      reason: opts.reason ? String(opts.reason) : null,
      dc: opts.dc == null || opts.dc === '' ? null : Number.isFinite(Number(opts.dc)) ? Math.max(1, Math.trunc(Number(opts.dc))) : null,
      secret: !!opts.secret,
      mode,
      count,
      results: results.map((r) => ({
        parts: r.parts,
        total: r.total,
        nat20: r.nat20,
        nat1: r.nat1
      })),
      source: 'web'
    };
  }

  function formatDicePart(part) {
    if (part.kind === 'flat') return `${part.sign < 0 ? '-' : '+'}${part.value}`;
    const label = `${part.count}d${part.sides}`;
    const rolls = part.rolls.length > 1 ? `[${part.rolls.join(', ')}]` : `${part.rolls[0]}`;
    let body;
    if (part.keep) {
      body = `${label} ${rolls} keep ${part.keep.mode === 'kh' ? 'highest' : 'lowest'} ${part.keep.n} → ${part.kept.join('+')}`;
    } else {
      body = `${label} ${rolls}`;
    }
    const sign = part.sign < 0 ? '-' : '';
    return `${sign}${body}`;
  }

  function rollResultText(result, record) {
    const tags = [result.nat20 ? 'NAT 20' : null, result.nat1 ? 'NAT 1' : null].filter(Boolean).join(' ');
    const outcome = record ? rollOutcome(record, result) : null;
    return `${result.parts.map(formatDicePart).join(' ')} ⇒ ${result.total}${tags ? `  ✦ ${tags}` : ''}${outcome?.label ? `  ✦ ${outcome.label}` : ''}`;
  }

  function formatRollRecord(record) {
    const header = `🎲 ${record.reason ? `${record.reason} — ` : ''}${record.expression}${record.mode ? ` (${record.mode})` : ''}`;
    return [header, ...record.results.map((r) => `   ${rollResultText(r, record)}`)].join('\n');
  }

  function rollSummary(record) {
    const totals = record.results.map((r) => r.total).join(', ');
    const tags = record.results.some((r) => r.nat20) ? ' [NAT 20]' : record.results.some((r) => r.nat1) ? ' [NAT 1]' : '';
    return `${record.reason ? `${record.reason}: ` : ''}${record.expression}${record.mode ? ` (${record.mode})` : ''} = ${totals}${tags}`;
  }

  function rollDC(record) {
    if (record && record.dc != null && record.dc !== '' && Number.isFinite(Number(record.dc))) return Math.max(1, Math.trunc(Number(record.dc)));
    const match = /(?:DC|难度)\s*[:：]?\s*(\d{1,2})/i.exec(String(record?.reason || ''));
    return match ? Math.max(1, Number(match[1])) : null;
  }

  function rollOutcome(record, result) {
    const dc = rollDC(record);
    const total = intOr(result?.total, 0);
    const nat20 = !!result?.nat20;
    const nat1 = !!result?.nat1;
    // Ruleset checks keep natural 20/1 as a narrative tag; only attacks and
    // death saves turn them into automatic success/failure.
    if (record?.criticalMode === 'narrative' || record?.check?.kind === 'd20_vs_dc') {
      if (dc == null) return { key: '', label: '', dc: null, total };
      return {
        key: total >= dc ? 'success' : 'failure',
        label: total >= dc ? '成功' : '失败',
        dc,
        total
      };
    }
    if (nat20) return { key: 'critical-success', label: '大成功', dc, total };
    if (nat1) return { key: 'critical-failure', label: '大失败', dc, total };
    if (dc == null) return { key: '', label: '', dc: null, total };
    return {
      key: total >= dc ? 'success' : 'failure',
      label: total >= dc ? '成功' : '失败',
      dc,
      total
    };
  }
