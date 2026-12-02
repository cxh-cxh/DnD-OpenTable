// Slice: 内容索引、读取、搜索、路径校验. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  /* ------------------------------------------------------------------ */
  /* Content access                                                     */
  /* ------------------------------------------------------------------ */

  function contentFiles(content) {
    return (content && content.files) || {};
  }

  function normalizeContentPath(path) {
    let p = String(path || '').replace(/\\/g, '/').replace(/^\.?\//, '');
    p = p.replace(/^content\/source\//, '').replace(/^source\//, '');
    if (!p || p.includes('..') || p.startsWith('/') || p.includes('\u0000')) {
      throw new Error(`invalid content path: ${path}`);
    }
    return p;
  }

  function firstHeading(text) {
    const m = /^\s*#\s+(.+)$/m.exec(String(text || ''));
    return m ? m[1].trim().slice(0, 80) : '';
  }

  function contentIndex(content) {
    const files = contentFiles(content);
    const entries = [];
    for (const [p, body] of Object.entries(files)) {
      if (p.startsWith('_meta/')) continue;
      entries.push({
        path: p,
        size: String(body).length,
        heading: firstHeading(body)
      });
    }
    entries.sort((a, b) => a.path.localeCompare(b.path));
    return entries;
  }

  function contentIndexText(content) {
    const entries = contentIndex(content);
    return entries.map((e) => `- ${e.path} (${formatBytes(e.size)})${e.heading ? ` — ${e.heading}` : ''}`).join('\n');
  }

  function readContent(content, path, options) {
    const p = normalizeContentPath(path);
    const files = contentFiles(content);
    if (!(p in files)) throw new Error(`content file not found: ${p}`);
    const text = String(files[p]);
    const opts = options || {};
    const start = Math.max(1, intOr(opts.line_start, 1));
    const count = clamp(intOr(opts.line_count, 4000), 1, 4000);
    const lines = text.split(/\r?\n/);
    const slice = lines.slice(start - 1, start - 1 + count);
    const truncated = start - 1 + count < lines.length;
    return {
      path: p,
      totalLines: lines.length,
      startLine: start,
      text: slice.join('\n') + (truncated ? `\n\n… [truncated at line ${start - 1 + count} of ${lines.length}; use line_start to continue]` : ''),
      truncated
    };
  }

  function searchContent(content, query, options) {
    const q = String(query || '').trim();
    if (!q) throw new Error('query is required');
    const opts = options || {};
    const max = clamp(intOr(opts.max_results, 8), 1, 20);
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const files = contentFiles(content);
    const results = [];
    for (const [p, body] of Object.entries(files)) {
      if (p.startsWith('_meta/')) continue;
      const lines = String(body).split(/\r?\n/);
      let score = 0;
      const hits = [];
      for (let i = 0; i < lines.length; i++) {
        const lower = lines[i].toLowerCase();
        let lineScore = 0;
        for (const term of terms) if (lower.includes(term)) lineScore++;
        if (!lineScore) continue;
        score += lineScore;
        if (hits.length < 3) {
          const around = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 2)).join('\n');
          hits.push({ line: i + 1, text: truncate(around, 400) });
        }
      }
      if (score > 0) results.push({ path: p, score, hits });
    }
    results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return results.slice(0, max);
  }

  function listContent(content, prefix) {
    const p = prefix ? normalizeContentPath(prefix) : '';
    return contentIndex(content).filter((e) => !p || e.path === p || e.path.startsWith(p.endsWith('/') ? p : `${p}/`));
  }
