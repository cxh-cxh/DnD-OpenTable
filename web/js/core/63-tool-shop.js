// Slice: 商店目录卡与 shop 工具. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const MAX_SHOP_ITEMS = 40;
  const SHOP_KIND_LABELS = { sells: '出售', buys: '收购', services: '服务' };

  function normalizeShopKind(value) {
    const key = String(value == null ? '' : value).trim().toLowerCase();
    return SHOP_KIND_LABELS[key] ? key : 'sells';
  }

  function shopKindLabel(kind) {
    return SHOP_KIND_LABELS[normalizeShopKind(kind)];
  }

  function shopPriceText(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return `${value} gp`;
    const text = oneLine(value, 80);
    return text || '—';
  }

  function normalizeShopItem(raw) {
    const item = isPlainObject(raw) ? raw : {};
    const name = oneLine(item.name || item.item || item.title, MAX_ITEM_NAME);
    if (!name) return null;
    return {
      name,
      description: oneLine(item.description || item.desc || item.text || item.notes, 240),
      price: shopPriceText(item.price ?? item.cost)
    };
  }

  function shopDisplayName(meta) {
    const store = oneLine(meta?.store, 120);
    const vendor = oneLine(meta?.vendor, 120);
    if (store && vendor && store !== vendor) return `${store}（${vendor}）`;
    return store || vendor || '商店';
  }

  function shopMessageText(meta) {
    const place = oneLine(meta?.location, 120);
    return `${shopDisplayName(meta)}的${shopKindLabel(meta?.kind)}目录（${(meta?.items || []).length} 项）${place ? ` · ${place}` : ''}`;
  }

  function shopPromptSummary(message, options) {
    const meta = message?.meta || {};
    const all = Array.isArray(meta.items) ? meta.items : [];
    const maxItems = clamp(intOr(options?.maxItems, 12), 1, MAX_SHOP_ITEMS);
    const maxChars = clamp(intOr(options?.maxChars, 1200), 200, 8000);
    const items = all.slice(0, maxItems);
    const store = oneLine(meta.store, 120);
    const vendor = oneLine(meta.vendor, 120);
    const place = oneLine(meta.location, 120);
    const names = [store || vendor, store && vendor && store !== vendor ? vendor : '', place].filter(Boolean);
    const lines = [`[商店目录·${shopKindLabel(meta.kind)}] ${names.join(' · ')}`];
    for (const item of items) {
      const name = oneLine(item?.name, MAX_ITEM_NAME);
      if (!name) continue;
      const price = shopPriceText(item.price);
      const description = oneLine(item.description, 90);
      lines.push(`- ${name}｜${price}${description ? `｜${description}` : ''}`);
    }
    if (all.length > items.length) lines.push(`（还有 ${all.length - items.length} 项未列出）`);
    const note = oneLine(meta.note, 240);
    if (note) lines.push(`备注：${note}`);
    return truncate(lines.join('\n'), maxChars);
  }

  function toolShop(game, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    const thread = activeThread(game);
    const threadId = ctx?.headlessThreadId || ctx?.threadId || thread?.id || game.state.activeThreadId || 'main';
    const vendor = oneLine(a.vendor, 120);
    if (!vendor) throw new Error('shop requires vendor');
    const rawItems = Array.isArray(a.items) ? a.items : [];
    if (!rawItems.length) throw new Error('shop requires at least one item');
    const items = [];
    for (const raw of rawItems) {
      const item = normalizeShopItem(raw);
      if (item) items.push(item);
      if (items.length >= MAX_SHOP_ITEMS) break;
    }
    if (!items.length) throw new Error('shop requires at least one item with a name');
    const store = oneLine(a.store || a.shop, 120) || vendor;
    const kind = normalizeShopKind(a.kind);
    const meta = {
      vendor,
      store,
      location: oneLine(a.location, 120),
      kind,
      items,
      note: oneLine(a.note, 300)
    };
    const round = roundForThread(game, threadId);
    if (round) meta.roundId = round.id;
    const message = pushChat(game, {
      role: 'shop',
      author: 'shop',
      threadId,
      text: shopMessageText(meta),
      meta
    });
    const preview = items.slice(0, 12).map((item) => (
      `- ${item.name} — ${item.price}${item.description ? ` — ${item.description}` : ''}`
    )).join('\n');
    const result = [
      `shop 卡片已展示到 [${thread?.name || threadId}]：${shopDisplayName(meta)} · ${items.length} 项（${shopKindLabel(kind)}）`,
      preview,
      items.length > 12 ? `...（卡片上还有 ${items.length - 12} 项）` : '',
      '仅展示：不扣钱、不增物、不改库存或价格。成交时用 inventory consume 付款、add 拿货。常备货、缺货和涨价写在 NPC/地点世界文件里；不要在正文重复整张表。'
    ].filter(Boolean).join('\n');
    return toolResult(true, result, { shopEvent: { messageId: message.id, threadId } });
  }
