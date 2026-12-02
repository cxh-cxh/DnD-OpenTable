// Slice: toolBook. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/reading.md
  function toolBook(game, args, ctx) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    if (action === 'define') {
      const payload = isPlainObject(args.book) ? { ...args.book } : (isPlainObject(args.spec) ? { ...args.spec } : null);
      if (!payload) throw new Error('book define requires a book object');
      if (args.book_id) payload.id = args.book_id;
      const book = normalizeBook(payload);
      if (!book) throw new Error('book title is required');
      if (book.file && worldPathKind(book.file) !== 'book') throw new Error(`book file must be under world/books/: ${book.file}`);
      const bookFile = book.file || (args.body !== undefined ? `world/books/${book.id}.md` : '');
      if (bookFile && args.body !== undefined) {
        const existingFile = worldFileByPath(game, bookFile);
        worldWrite(game, {
          path: bookFile,
          kind: 'book',
          title: book.title,
          summary: oneLine(book.description || book.title, 500),
          body: String(args.body || ''),
          base_rev: existingFile?.rev,
          meta: { bookId: book.id }
        }, { actor: 'dm1', threadId: thread?.id });
        book.file = bookFile;
      }
      const books = Array.isArray(game.state.books) ? game.state.books : [];
      const index = books.findIndex((entry) => entry.id === book.id);
      if (index >= 0) {
        book.createdAt = books[index].createdAt || book.createdAt;
        book.updatedAt = nowIso();
        books[index] = book;
      } else {
        if (books.length >= MAX_BOOKS) throw new Error(`too many books (max ${MAX_BOOKS})`);
        books.push(book);
      }
      game.state.books = books;
      touchGame(game);
      return toolResult(true, `book ${index >= 0 ? 'updated' : 'defined'}: ${book.id} — ${book.title} (${formatReadingMinutes(book.minutes)})`);
    }
    if (action === 'list') {
      const books = [];
      if (args.book_id) {
        const book = bookById(game, args.book_id);
        if (!book) throw new Error(`book not found: ${args.book_id}`);
        books.push(book);
      } else {
        const ids = bookListIdsForLine(game, args);
        for (const id of ids) {
          const book = bookById(game, id);
          if (book) books.push(book);
        }
      }
      if (!books.length) return toolResult(true, 'no books');
      const lines = books.slice(0, 80).map((book) => {
        const copies = Object.values(game.characters || {}).reduce(
          (n, ch) => n + (ch.inventory || []).filter((item) => item.bookId === book.id).length,
          0
        );
        return `${book.id} | ${book.title} | ${book.language || '无语言门槛'} | ${formatReadingMinutes(book.minutes)} | ${book.repeatable ? '可重读' : '一次性'}${copies ? ` | 副本 ${copies}` : ''}`;
      });
      if (books.length > 80) lines.push(`... (${books.length - 80} more)`);
      return toolResult(true, lines.join('\n'));
    }
    if (action === 'status') {
      const ids = args.book_id ? [args.book_id] : [...bookListIdsForLine(game, { all: true })];
      const books = ids.map((id) => bookById(game, id)).filter(Boolean);
      if (!books.length) return toolResult(true, 'no books');
      return toolResult(true, books.map((book) => bookStatusLine(game, book, thread, args.character_id)).join('\n\n'));
    }
    if (action === 'start') return bookStart(game, args, ctx);
    if (action === 'resolve') {
      const book = bookById(game, args.book_id);
      if (!book) throw new Error(`book not found: ${args.book_id}`);
      if (args.note && !args.character_id) throw new Error('book resolve note requires character_id');
      const updates = [];
      if (Array.isArray(args.discoveries)) {
        for (const entry of args.discoveries) {
          if (isPlainObject(entry)) updates.push(entry);
        }
      } else if (args.discovery_id) {
        updates.push({ id: args.discovery_id, text: args.discovery_text, kind: args.discovery_kind });
      }
      if (!updates.length && !Array.isArray(args.result_tags) && !args.note) {
        throw new Error('book resolve needs discoveries, result_tags or note');
      }
      const resolved = [];
      for (const update of updates) {
        const key = oneLine(update.id || update.label, 120);
        const discovery = (book.discoveries || []).find((entry) => entry.id === key || entry.label === key);
        if (!discovery) throw new Error(`discovery not found: ${key}`);
        const text = normalizeItemDescription(update.text ?? update.discovery_text, 4000);
        if (text) {
          discovery.text = text;
          resolved.push(discovery);
        }
        if (update.kind != null) discovery.kind = normalizeUpdateKind(update.kind);
      }
      const extraTags = uniqueStrings(args.result_tags, MAX_BOOK_RESULTS, 120);
      const targets = args.character_id
        ? [oneLine(args.character_id, 80)].filter(Boolean)
        : Object.entries(game.readings || {})
            .filter(([, map]) => map?.[book.id]?.completedAt)
            .map(([characterId]) => characterId);
      for (const characterId of targets) {
        const record = readingRecordFor(game, characterId, book.id);
        if (!record) continue;
        if (extraTags.length) record.results = uniqueStrings([...record.results, ...extraTags], MAX_BOOK_RESULTS, 120);
        for (const discovery of resolved) {
          record.results = uniqueStrings([...record.results, `揭示：${discovery.label}`], MAX_BOOK_RESULTS, 120);
        }
        if (args.note) record.notes = [record.notes, normalizeItemDescription(args.note, MAX_READING_NOTES)].filter(Boolean).join('\n\n');
      }
      book.updatedAt = nowIso();
      if (targets.length && resolved.length) {
        pushReadingChatEvent(game, {
          kind: 'resolved',
          threadId: activeThread(game)?.id,
          participants: targets,
          bookId: book.id,
          bookTitle: book.title,
          resultTags: resolved.map((entry) => `揭示：${entry.label}`),
          text: `《${book.title}》的发现已整理：${resolved.map((entry) => entry.label).join('、')}`
        });
      }
      touchGame(game);
      return toolResult(true, `resolved ${resolved.map((entry) => entry.label).join('、') || 'reading notes'} on 《${book.title}》`);
    }
    throw new Error(`unknown book action: ${action}`);
  }
