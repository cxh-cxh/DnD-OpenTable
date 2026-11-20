  function safeParseJson(text, fallback) {
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  }


  function extractTag(text, tag) {
    const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const match = re.exec(String(text || ''));
    return match ? match[1].trim() : '';
  }

  function stripJsonFences(text) {
    let t = String(text || '').trim().replace(/^\uFEFF/, '');
    const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/.exec(t);
    return fence ? fence[1].trim() : t;
  }

  function repairJsonText(text) {
    return String(text || '')
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");
  }

  function parseJsonObject(text, errorMessage) {
    const stripped = stripJsonFences(text);
    const attempts = [stripped];
    const first = stripped.indexOf('{');
    const last = stripped.lastIndexOf('}');
    if (first >= 0 && last > first) attempts.push(stripped.slice(first, last + 1));
    for (const attempt of attempts) {
      for (const candidate of [attempt, repairJsonText(attempt)]) {
        try {
          const data = JSON.parse(candidate);
          if (isPlainObject(data)) return data;
        } catch {
          /* try next */
        }
      }
    }
    throw new Error(errorMessage || '没有找到合法的 JSON。');
  }

  /**
   * Shared IndexedDB + localStorage library persistence.
   * Shared IndexedDB + localStorage library persistence.
   *
   * Both the scenario and character libraries store a full list in one object
   * store and fall back to localStorage when IndexedDB is unavailable. The
   * caller owns normalization and list semantics; this factory only persists.
   */
