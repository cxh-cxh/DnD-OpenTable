// Slice: World FS 索引、查找、搜索、读取. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/world-fs.md
  function worldVisibleToThread(file, threadId, includeArchived) {
    if (!file) return false;
    if (file.archived && !includeArchived) return false;
    if (threadId === '*') return !file.scope || file.scope === 'global';
    if (!file.scope || file.scope === 'global') return true;
    return !!threadId && file.scope === 'thread' && file.threadId === threadId;
  }

  function worldPublicFile(file) {
    if (!file || file.archived || file.secret || file.visibility !== 'players') return false;
    return file.path === 'world/notes/campaign.md'
      || file.path === 'world/notes/campaign-card.md'
      || file.path.startsWith('world/handouts/');
  }

  function worldThreadId(game, explicit) {
    if (explicit === '*') return '*';
    return oneLine(explicit, 80) || oneLine(game?.state?.activeThreadId, 80) || 'main';
  }

  function worldIndex(game, options) {
    const opts = options || {};
    const threadId = worldThreadId(game, opts.threadId);
    const prefix = opts.prefix ? (() => {
      try { return normalizeContentPath(opts.prefix); } catch { return ''; }
    })() : '';
    const publicOnly = opts.publicOnly === true;
    const entries = [];
    for (const file of Object.values(game?.worldFs?.files || {})) {
      if (!worldVisibleToThread(file, threadId, opts.includeArchived === true)) continue;
      if (opts.kind && file.kind !== opts.kind) continue;
      if (prefix && file.path !== prefix && !file.path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)) continue;
      if (publicOnly && !worldPublicFile(file)) continue;
      entries.push({
        path: file.path,
        kind: file.kind,
        title: file.title,
        summary: file.summary,
        tags: file.tags.slice(),
        aliases: file.aliases.slice(),
        headings: worldHeadings(file.body),
        scope: file.scope,
        threadId: file.threadId,
        visibility: file.visibility,
        secret: file.secret,
        updatedAt: file.updatedAt,
        rev: file.rev,
        archived: file.archived
      });
    }
    entries.sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
    if (opts.limit !== undefined) return entries.slice(0, clamp(intOr(opts.limit, 50), 1, 200));
    return entries;
  }

  function worldLookup(game, options) {
    const opts = options || {};
    const name = String(opts.name || opts.query || '').trim().toLowerCase();
    if (!name) return [];
    const threadId = worldThreadId(game, opts.threadId);
    const scored = [];
    for (const file of Object.values(game?.worldFs?.files || {})) {
      if (!worldVisibleToThread(file, threadId)) continue;
      if (opts.kind && file.kind !== opts.kind) continue;
      const title = String(file.title || '').toLowerCase();
      const aliases = file.aliases.map((value) => String(value).toLowerCase());
      const id = String(file.meta?.id || file.path.split('/').pop().replace(/\.md$/i, '')).toLowerCase();
      const summary = String(file.summary || '').toLowerCase();
      const tags = file.tags.map((value) => String(value).toLowerCase());
      const headings = worldHeadings(file.body).map((value) => value.toLowerCase());
      const body = String(file.body || '').toLowerCase();
      let score = 0;
      let match = '';
      if (title === name) { score = 100; match = 'title'; }
      else if (aliases.includes(name)) { score = 90; match = 'alias'; }
      else if (id === name) { score = 80; match = 'id'; }
      else if (summary.includes(name) || tags.some((tag) => tag.includes(name))) { score = 30; match = 'summary'; }
      else if (headings.some((heading) => heading.includes(name))) { score = 20; match = 'heading'; }
      else if (body.includes(name)) { score = 5; match = 'body'; }
      if (score > 0) scored.push({ file, score, match });
    }
    scored.sort((a, b) => b.score - a.score || String(b.file.updatedAt).localeCompare(String(a.file.updatedAt)));
    return scored.slice(0, 5).map(({ file, match }) => ({
      path: file.path,
      kind: file.kind,
      title: file.title,
      summary: file.summary,
      match
    }));
  }

  function worldSearch(game, options) {
    const opts = options || {};
    const query = String(opts.query || '').trim();
    if (!query) throw new Error('world_search query is required');
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const threadId = worldThreadId(game, opts.threadId);
    const prefix = opts.prefix ? (() => {
      try { return normalizeContentPath(opts.prefix); } catch { return ''; }
    })() : '';
    const max = clamp(intOr(opts.limit, 8), 1, 20);
    const results = [];
    for (const file of Object.values(game?.worldFs?.files || {})) {
      if (!worldVisibleToThread(file, threadId)) continue;
      if (prefix && file.path !== prefix && !file.path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)) continue;
      const title = String(file.title || '');
      const aliases = file.aliases.join(' ');
      const summary = String(file.summary || '');
      const tags = file.tags.join(' ');
      const headings = worldHeadings(file.body).join(' ');
      const body = String(file.body || '');
      let score = 0;
      for (const term of terms) {
        if (title.toLowerCase().includes(term)) score += 10;
        if (aliases.toLowerCase().includes(term)) score += 8;
        if (summary.toLowerCase().includes(term)) score += 4;
        if (tags.toLowerCase().includes(term)) score += 4;
        if (headings.toLowerCase().includes(term)) score += 3;
        if (body.toLowerCase().includes(term)) score += 1;
      }
      if (!score) continue;
      const lines = body.split(/\r?\n/);
      const hits = [];
      for (let i = 0; i < lines.length && hits.length < 3; i++) {
        const lower = lines[i].toLowerCase();
        if (!terms.some((term) => lower.includes(term))) continue;
        hits.push({
          line: i + 1,
          text: truncate(lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 2)).join('\n'), 400)
        });
      }
      results.push({ path: file.path, kind: file.kind, title: file.title, summary: file.summary, score, hits });
    }
    results.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return results.slice(0, max);
  }

  function worldRead(game, options) {
    const opts = options || {};
    const file = worldFileByPath(game, opts.path);
    const threadId = worldThreadId(game, opts.threadId);
    if (!file || !worldVisibleToThread(file, threadId) || (opts.publicOnly === true && !worldPublicFile(file))) {
      throw new Error(`world file not found or not visible in this thread: ${opts.path}`);
    }
    const mode = ['summary', 'outline', 'full'].includes(opts.mode) ? opts.mode : 'summary';
    const headings = worldHeadings(file.body);
    const summaryText = [
      worldFileFrontmatter(file),
      '',
      `# ${file.title}`,
      '',
      file.summary,
      file.tags.length ? `Tags: ${file.tags.join(', ')}` : '',
      file.aliases.length ? `Aliases: ${file.aliases.join(', ')}` : '',
      file.meta?.links?.length ? `Links: ${file.meta.links.join(', ')}` : '',
      headings.length ? `Headings: ${headings.join(' / ')}` : ''
    ].filter((line) => line !== '').join('\n');
    if (mode === 'summary') {
      return { path: file.path, mode, rev: file.rev, totalLines: file.body.split(/\r?\n/).length, text: summaryText, headings, meta: deepClone(file.meta) };
    }
    if (mode === 'outline') {
      const outlineText = String(file.body || '').split(/\r?\n/).filter((line) => /^#{1,3}\s+/.test(line)).join('\n');
      return { path: file.path, mode, rev: file.rev, totalLines: file.body.split(/\r?\n/).length, text: outlineText, headings, meta: deepClone(file.meta) };
    }
    const lines = file.body.split(/\r?\n/);
    const start = Math.max(1, intOr(opts.line_start, 1));
    const count = clamp(intOr(opts.line_count, DEFAULT_WORLD_READ_LINES), 1, MAX_WORLD_READ_LINES);
    const slice = lines.slice(start - 1, start - 1 + count);
    const truncated = start - 1 + count < lines.length;
    return {
      path: file.path,
      mode,
      rev: file.rev,
      totalLines: lines.length,
      text: slice.join('\n') + (truncated ? `\n\n… [truncated at line ${start - 1 + count} of ${lines.length}]` : ''),
      headings,
      meta: deepClone(file.meta)
    };
  }

  function worldFindRoute(game, name, threadId) {
    const wanted = String(name || '').trim().toLowerCase();
    if (!wanted) return null;
    const files = Object.values(game?.worldFs?.files || {})
      .filter((file) => file.kind === 'route' && worldVisibleToThread(file, worldThreadId(game, threadId)));
    const slug = slugify(wanted);
    const exact = files.find((file) => {
      const id = String(file.meta?.id || file.path.split('/').pop().replace(/\.md$/i, '')).toLowerCase();
      const aliases = file.aliases.map((value) => String(value).toLowerCase());
      const from = String(file.meta?.from || '').toLowerCase();
      const to = String(file.meta?.to || '').toLowerCase();
      return id === wanted || aliases.includes(wanted)
        || String(file.title || '').toLowerCase() === wanted
        || from === wanted || to === wanted;
    });
    if (exact) return exact;
    return files.find((file) => slugify(file.title) === slug || slugify(file.path.split('/').pop().replace(/\.md$/i, '')) === slug) || null;
  }

  function worldFindLocation(game, name, threadId) {
    const wanted = String(name || '').trim().toLowerCase();
    if (!wanted) return null;
    const files = Object.values(game?.worldFs?.files || {})
      .filter((file) => file.kind === 'location' && worldVisibleToThread(file, worldThreadId(game, threadId)));
    const slug = slugify(wanted);
    const exact = files.find((file) => {
      const id = String(file.meta?.id || file.path.split('/').pop().replace(/\.md$/i, '')).toLowerCase();
      const aliases = file.aliases.map((value) => String(value).toLowerCase());
      return id === wanted || aliases.includes(wanted) || String(file.title || '').toLowerCase() === wanted;
    });
    if (exact) return exact;
    return files.find((file) => slugify(file.title) === slug || slugify(file.path.split('/').pop().replace(/\.md$/i, '')) === slug) || null;
  }
