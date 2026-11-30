// Slice: 物品规范化、背包、装备同步. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/inventory.md
  function normalizeItemTags(raw) {
    const list = Array.isArray(raw)
      ? raw
      : (typeof raw === 'string' ? raw.split(/[,，;；]/) : []);
    const out = [];
    for (const value of list) {
      const tag = oneLine(value, 30);
      if (tag && !out.includes(tag)) out.push(tag);
      if (out.length >= MAX_ITEM_TAGS) break;
    }
    return out;
  }

  function normalizeItemQuantity(value, fallback = 1) {
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 1) return fallback;
    return Math.min(n, MAX_ITEM_QUANTITY);
  }

  function normalizeItemSurvivalEffect(value) {
    if (value === undefined || value === null || value === '') return 0;
    return clamp(intOr(value, 0), 0, SURVIVAL_MAX);
  }

  // Healing is a fixed item effect, not a separate DM step. The value is a
  // dice expression ("2d4+2") or a flat amount ("4"); `inventory consume`
  // rolls/applies it atomically.
  const LEGACY_HEALING_ITEMS = {
    'potion of healing': '2d4+2',
    'potion of greater healing': '4d4+4',
    'potion of superior healing': '8d4+8',
    'potion of supreme healing': '10d4+20',
    '治疗药水': '2d4+2',
    '高等治疗药水': '4d4+4',
    '强效治疗药水': '8d4+8',
    '极效治疗药水': '10d4+20'
  };

  function normalizeItemHealEffect(value) {
    if (value === undefined || value === null || value === '') return '';
    const text = String(value).trim();
    if (!text) return '';
    try {
      const terms = parseDiceExpression(text);
      const minimum = terms.reduce((sum, term) => {
        const magnitude = term.kind === 'dice'
          ? (term.keep ? term.keep.n : term.count)
          : term.value;
        return sum + (term.sign < 0 ? -magnitude : magnitude);
      }, 0);
      if (minimum <= 0) return '';
    } catch {
      return '';
    }
    return text;
  }

  function inferLegacyItemHeal(name) {
    const key = String(name || '').trim().toLowerCase();
    return LEGACY_HEALING_ITEMS[key] || '';
  }

  // Legacy saves often encode counts in the name ("20 bolts", "2 药水",
  // "20 支箭"). Migrate the unambiguous non-equipment forms once, then keep
  // quantity as the source of truth. Equipment names stay untouched because a
  // count of weapons should be separate entries, not one stack.
  function splitLegacyItemCount(name, tags, bookId) {
    if (bookId) return null;
    const text = String(name || '').trim();
    if (!text) return null;
    const patterns = [
      /^(\d+)\s*[x×]\s*(.+)$/i,
      /^(\d+)\s*(支|瓶|个|把|张|份|包|袋|盒|捆|卷|根|块|枚|件|套|本|颗|粒|发|只|双|对)\s*(.+)$/,
      /^(\d+)\s+(.+)$/
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match) continue;
      const quantity = Number(match[1]);
      const base = String(match[match.length - 1] || '').trim();
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) return null;
      if (!base || inferItemSlot(base, tags)) return null;
      return { name: oneLine(base, MAX_ITEM_NAME), quantity };
    }
    return null;
  }

  // Stackable items share name, tags, description and annotation history.
  // Equipment and books stay distinct even when their labels match.
  function inventoryStackKey(item) {
    if (!item || item.slot || item.bookId) return '';
    const tags = (item.tags || []).map((tag) => String(tag).toLowerCase()).sort();
    const updates = (item.updates || []).map((update) => `${update.kind || 'other'}:${update.text || ''}`).join('\n');
    return JSON.stringify([
      String(item.name || '').toLowerCase(),
      tags,
      item.description || '',
      item.satiety || 0,
      item.energy || 0,
      item.heal || '',
      updates
    ]);
  }

  function findStack(items, item) {
    const key = inventoryStackKey(item);
    return key ? (items || []).find((entry) => inventoryStackKey(entry) === key) || null : null;
  }

  // Merges into an existing stack when possible, otherwise pushes the entry.
  // Returns the stack that now holds the quantity.
  function addItemToStack(items, item) {
    const existing = findStack(items, item);
    if (existing) {
      const room = MAX_ITEM_QUANTITY - existing.quantity;
      if (room > 0) {
        const take = Math.min(room, item.quantity);
        existing.quantity += take;
        item.quantity -= take;
        if (item.quantity <= 0) return existing;
      }
    }
    items.push(item);
    return item;
  }

  function normalizeItemSlot(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (ITEM_SLOTS.includes(raw)) return raw;
    const aliases = {
      '武器': 'weapon',
      '护甲': 'armor',
      '盔甲': 'armor',
      '盾牌': 'shield',
      '饰品': 'accessory',
      'weapon': 'weapon',
      'armor': 'armor',
      'shield': 'shield',
      'accessory': 'accessory'
    };
    return aliases[raw] || '';
  }

  function inferItemSlot(name, tags) {
    const text = `${name || ''} ${(tags || []).join(' ')}`.toLowerCase();
    if (/盾|shield/.test(text)) return 'shield';
    if (/护甲|盔甲|链甲|皮甲|板甲|armor|armour|chain mail|plate|leather/.test(text)) return 'armor';
    if (/武器|weapon|远程|近战|剑|弓|斧|矛|匕首|锤|弩|法杖|长柄|sword|bow|axe|spear|dagger|hammer|crossbow|staff/.test(text)) return 'weapon';
    if (/饰品|护符|戒指|项链|accessory|amulet|ring|necklace/.test(text)) return 'accessory';
    return '';
  }

  function normalizeItemDescription(value, max) {
    const text = String(value == null ? '' : value)
      .replace(/\u0000/g, '')
      .replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const out = lines.join('\n');
    return max ? out.slice(0, max) : out;
  }

  function normalizeUpdateKind(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (UPDATE_KINDS.includes(raw)) return raw;
    const aliases = {
      '推断': 'inferred',
      '猜测': 'inferred',
      '怀疑': 'inferred',
      '确认': 'confirmed',
      '证实': 'confirmed',
      '传闻': 'rumor',
      '听说': 'rumor',
      '更正': 'correction',
      '修正': 'correction',
      '补充': 'other',
      'note': 'other'
    };
    return aliases[raw] || 'other';
  }

  function normalizeItemUpdates(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    const ids = new Set();
    for (const [index, value] of list.entries()) {
      const update = typeof value === 'string' ? { text: value } : (isPlainObject(value) ? value : {});
      const text = normalizeItemDescription(update.text || update.note || update.description, MAX_UPDATE_TEXT);
      if (!text) continue;
      let id = oneLine(update.id, 80) || `note-${index + 1}`;
      while (ids.has(id)) id = uid('note');
      ids.add(id);
      out.push({
        id,
        kind: normalizeUpdateKind(update.kind || update.source),
        text,
        at: oneLine(update.at || update.createdAt, 40)
      });
      if (out.length >= MAX_ITEM_UPDATES) break;
    }
    return out;
  }

  function normalizeItemIcon(value) {
    const text = String(value == null ? '' : value).replace(/\u0000/g, '').trim();
    if (!text) return '';
    let first = text;
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text);
        first = segments[Symbol.iterator]().next().value?.segment || '';
      } else {
        first = Array.from(text)[0] || '';
      }
    } catch {
      first = Array.from(text)[0] || '';
    }
    if (!first || first.length > 24) return '';
    if (/[<>&]/u.test(first)) return '';
    if (!/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(first)) return '';
    return first;
  }

  function normalizeInventoryItem(raw, fallbackIndex) {
    if (typeof raw === 'string') {
      const name = oneLine(raw, MAX_ITEM_NAME);
      if (!name) return null;
      const tags = [];
      const legacy = splitLegacyItemCount(name, tags, '');
      const finalName = legacy?.name || name;
      return {
        id: uid('item'),
        name: finalName,
        quantity: legacy?.quantity || 1,
        icon: '',
        tags,
        slot: inferItemSlot(finalName, tags),
        equipped: false,
        description: '',
        updates: [],
        bookId: '',
        satiety: 0,
        energy: 0,
        heal: inferLegacyItemHeal(finalName)
      };
    }
    const item = isPlainObject(raw) ? raw : {};
    const name = oneLine(item.name || item.title, MAX_ITEM_NAME);
    if (!name) return null;
    const id = oneLine(item.id, 80)
      || (Number.isInteger(fallbackIndex) ? `item-${fallbackIndex + 1}` : uid('item'));
    const tags = normalizeItemTags(item.tags || item.keywords || item.properties);
    const bookId = oneLine(item.bookId || item.book_id, 80);
    const legacy = item.quantity === undefined ? splitLegacyItemCount(name, tags, bookId) : null;
    const finalName = legacy?.name || name;
    const slot = normalizeItemSlot(item.slot) || inferItemSlot(finalName, tags);
    return {
      id,
      name: finalName,
      quantity: normalizeItemQuantity(item.quantity ?? legacy?.quantity, 1),
      icon: normalizeItemIcon(item.icon),
      tags,
      slot,
      equipped: !!slot && !!item.equipped,
      description: normalizeItemDescription(item.description || item.desc || item.text || item.notes, MAX_ITEM_DESCRIPTION),
      updates: normalizeItemUpdates(item.updates || item.annotations),
      bookId,
      satiety: normalizeItemSurvivalEffect(item.satiety ?? item.survival?.satiety),
      energy: normalizeItemSurvivalEffect(item.energy ?? item.survival?.energy),
      heal: normalizeItemHealEffect(item.heal ?? item.effects?.heal) || inferLegacyItemHeal(finalName)
    };
  }

  function normalizeInventory(raw, fallbackEquipment) {
    const source = Array.isArray(raw)
      ? raw
      : (Array.isArray(fallbackEquipment) ? fallbackEquipment : []);
    const out = [];
    const ids = new Set();
    for (const value of source) {
      const item = normalizeInventoryItem(value, out.length);
      if (!item) continue;
      if (!findStack(out, item) && out.length >= MAX_INVENTORY_ITEMS) break;
      if (ids.has(item.id)) item.id = uid('item');
      ids.add(item.id);
      addItemToStack(out, item);
    }
    return out;
  }

  function mergeInventoryMeta(items, original) {
    const previous = Array.isArray(original) ? original : [];
    const byName = new Map(previous.map((item) => [String(item.name || '').toLowerCase(), item]));
    return (Array.isArray(items) ? items : []).map((item) => {
      const old = byName.get(String(item.name || '').toLowerCase());
      if (!old) return item;
      return {
        ...item,
        id: old.id,
        quantity: item.quantity ?? old.quantity ?? 1,
        icon: old.icon || item.icon,
        slot: old.slot || item.slot,
        equipped: old.equipped && (old.slot || item.slot),
        updates: Array.isArray(old.updates) ? old.updates : item.updates,
        bookId: old.bookId || '',
        satiety: old.satiety ?? item.satiety ?? 0,
        energy: old.energy ?? item.energy ?? 0,
        heal: old.heal || item.heal || ''
      };
    });
  }

  function syncEquipment(ch) {
    ch.equipment = (ch.inventory || []).map((item) => item.name);
  }
