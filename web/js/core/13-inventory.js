// Slice: 物品规范化、背包、装备同步、装备需求/效果、攻击档案. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/inventory.md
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
      item.tier || 0,
      item.damage || '',
      item.damageType || '',
      (item.weaponProperties || []).join(','),
      JSON.stringify(item.requirements || {}),
      JSON.stringify(item.effects || []),
      item.price || 0,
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

  function normalizeEquipmentTier(value) {
    return clamp(intOr(value, 0), 0, 5);
  }

  const REQUIREMENT_CLASS_KEYS = ['class', 'classes', 'excludeclass', 'excludeclasses', 'exclude_class', 'exclude_classes'];
  const REQUIREMENT_ATTRIBUTE_ALIASES = {
    str: 'str', strength: 'str', '力量': 'str',
    dex: 'dex', dexterity: 'dex', '敏捷': 'dex',
    con: 'con', constitution: 'con', '体质': 'con',
    int: 'int', intelligence: 'int', '智力': 'int',
    wis: 'wis', wisdom: 'wis', '感知': 'wis',
    cha: 'cha', charisma: 'cha', '魅力': 'cha'
  };

  function normalizeRequirementKey(value) {
    const key = String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_-]+/g, '');
    return REQUIREMENT_ATTRIBUTE_ALIASES[key] || key;
  }

  function isClassRequirementKey(value) {
    const key = String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_-]+/g, '');
    return REQUIREMENT_CLASS_KEYS.includes(key);
  }

  function requirementNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (typeof value === 'string' && value.trim() !== '') return Number(value);
    return NaN;
  }

  function normalizeEquipmentRequirementAttributes(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const out = {};
    for (const [key, value] of Object.entries(src)) {
      if (isClassRequirementKey(key)) continue;
      const attr = normalizeRequirementKey(key);
      if (!/^[a-z][a-z0-9_]{0,19}$/.test(attr)) continue;
      const min = requirementNumber(value);
      if (!Number.isInteger(min) || min < 1 || min > 30) continue;
      out[attr] = min;
    }
    return out;
  }

  // Equipment requirements only hard-check attributes. Classes are not part of
  // the model: a high-STR wizard can wield a greatsword.
  function normalizeEquipmentRequirements(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const attributes = normalizeEquipmentRequirementAttributes(
      isPlainObject(src.attributes) ? src.attributes : src
    );
    return Object.keys(attributes).length ? { attributes } : {};
  }

  function requirementKeysForRuleset(ruleset) {
    const keys = new Set((ruleset?.attributes || []).map((attr) => normalizeRequirementKey(attr.key)).filter(Boolean));
    if (ruleset?.id === 'dnd5e') for (const key of ABILITY_KEYS) keys.add(key);
    return keys;
  }

  // Strict input validation for the inventory tool. Normalization stays lenient
  // for old saves, but a DM-authored requirement must not silently disappear.
  function validateEquipmentRequirementsInput(raw, ch) {
    if (raw === undefined || raw === null) return '';
    if (!isPlainObject(raw)) return 'requirements 必须是对象，例如 {"attributes":{"str":13}}；装备没有职业限制';
    const attributes = isPlainObject(raw.attributes)
      ? raw.attributes
      : (raw.attributes === undefined ? raw : null);
    if (!isPlainObject(attributes)) return 'requirements.attributes 必须是对象，例如 {"str":13}';
    const allowed = requirementKeysForRuleset(characterRuleset(ch));
    for (const [key, value] of Object.entries(attributes)) {
      if (isClassRequirementKey(key)) continue;
      const attr = normalizeRequirementKey(key);
      if (!/^[a-z][a-z0-9_]{0,19}$/.test(attr)) return `属性需求键不合法：${key}`;
      if (allowed.size && !allowed.has(attr)) {
        return `未知属性需求键：${key}；当前规则包可用：${[...allowed].join('/')}`;
      }
      const min = requirementNumber(value);
      if (!Number.isInteger(min) || min < 1 || min > 30) {
        return `requirements.attributes.${key} 必须是 1–30 的整数`;
      }
    }
    return '';
  }

  function validateEquipmentEffectsInput(raw) {
    if (raw === undefined || raw === null) return '';
    if (!Array.isArray(raw)) return 'effects 必须是数组';
    if (raw.length > MAX_ITEM_EFFECTS) return `effects 最多 ${MAX_ITEM_EFFECTS} 条`;
    for (const value of raw) {
      if (!isPlainObject(value)) return 'effects 的每一项必须是对象';
      if (!oneLine(value.value ?? value.bonus ?? value.text, MAX_ITEM_EFFECT_TEXT)) {
        return 'effects 每项都需要 value，例如 {"kind":"attack","value":"+1"}';
      }
    }
    return '';
  }

  function normalizeEquipmentEffectKind(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    const aliases = {
      hit: 'attack',
      tohit: 'attack',
      '命中': 'attack',
      '伤害': 'damage',
      '检定': 'check',
      '豁免': 'save',
      '先攻': 'initiative',
      '速度': 'speed'
    };
    const kind = aliases[raw] || raw;
    return EQUIPMENT_EFFECT_KINDS.includes(kind) ? kind : 'other';
  }

  function normalizeEquipmentEffects(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    for (const value of list) {
      if (!isPlainObject(value)) continue;
      const kind = normalizeEquipmentEffectKind(value.kind || value.type);
      const text = oneLine(value.value ?? value.bonus ?? value.text, MAX_ITEM_EFFECT_TEXT);
      if (!text) continue;
      const effect = { kind, value: text };
      const target = oneLine(value.target, 40);
      const condition = oneLine(value.condition, 120);
      const note = oneLine(value.note, MAX_ITEM_EFFECT_NOTE);
      if (target) effect.target = target;
      if (condition) effect.condition = condition;
      if (note) effect.note = note;
      out.push(effect);
      if (out.length >= MAX_ITEM_EFFECTS) break;
    }
    return out;
  }

  const WEAPON_PROPERTY_ALIASES = {
    '灵巧': 'finesse',
    '轻型': 'light',
    '重型': 'heavy',
    '双手': 'two-handed',
    '多用途': 'versatile',
    '长柄': 'reach',
    '投掷': 'thrown',
    '远程': 'ranged',
    '弹药': 'ammunition',
    '装填': 'loading'
  };

  const DAMAGE_TYPE_ALIASES = {
    '挥砍': 'slashing',
    '劈砍': 'slashing',
    '斩击': 'slashing',
    '穿刺': 'piercing',
    '刺击': 'piercing',
    '钝击': 'bludgeoning',
    '打击': 'bludgeoning',
    '火焰': 'fire',
    '寒冷': 'cold',
    '闪电': 'lightning',
    '强酸': 'acid',
    '酸蚀': 'acid',
    '毒素': 'poison',
    '雷鸣': 'thunder',
    '力场': 'force',
    '光耀': 'radiant',
    '黯蚀': 'necrotic',
    '心灵': 'psychic'
  };

  function normalizeDamageType(value) {
    const text = oneLine(value, 40).toLowerCase();
    return DAMAGE_TYPE_ALIASES[text] || text;
  }

  const DAMAGE_TYPE_WORDS = new Set([
    ...Object.keys(DAMAGE_TYPE_ALIASES),
    ...Object.values(DAMAGE_TYPE_ALIASES),
    'slashing', 'piercing', 'bludgeoning', 'fire', 'cold', 'lightning', 'acid',
    'poison', 'thunder', 'force', 'radiant', 'necrotic', 'psychic', 'damage'
  ]);

  function isDiceExpression(value) {
    try {
      parseDiceExpression(value);
      return true;
    } catch {
      return false;
    }
  }

  function normalizeWeaponProperties(raw) {
    const list = Array.isArray(raw)
      ? raw
      : (typeof raw === 'string' ? raw.split(/[,，;；/]/) : []);
    const out = [];
    for (const value of list) {
      const rawProp = oneLine(value, 30).toLowerCase();
      const prop = WEAPON_PROPERTY_ALIASES[rawProp] || rawProp;
      if (prop && !out.includes(prop)) out.push(prop);
      if (out.length >= MAX_ITEM_WEAPON_PROPERTIES) break;
    }
    return out;
  }

  // Keep the stored dice expression verbatim after validating it. A trailing
  // damage-type word ("1d8 + 1 slashing") is tolerated, but a flat modifier is
  // never silently dropped. Old saves with junk damage degrade to an empty
  // string instead of failing the load.
  function normalizeItemDamage(value) {
    const text = oneLine(value, 40);
    if (!text) return '';
    const candidates = [text];
    const noClause = text.replace(/[,，;；].*$/, '').trim();
    if (noClause && noClause !== text) candidates.push(noClause);
    const bases = [noClause || text];
    const noParen = (noClause || text).replace(/\s*[（(][^（）()]*[）)]\s*$/, '').trim();
    if (noParen && noParen !== bases[0]) bases.push(noParen);
    for (const base of bases) {
      const tokens = base.split(/\s+/).filter(Boolean);
      while (tokens.length > 1 && DAMAGE_TYPE_WORDS.has(tokens[tokens.length - 1].toLowerCase())) tokens.pop();
      const stripped = tokens.join(' ');
      if (stripped && !candidates.includes(stripped)) candidates.push(stripped);
    }
    for (const candidate of candidates) {
      if (isDiceExpression(candidate)) return candidate;
    }
    return '';
  }

  function equipmentEffectSummary(effect) {
    const labels = {
      attack: '命中',
      damage: '伤害',
      ac: 'AC',
      save: '豁免',
      check: '检定',
      initiative: '先攻',
      speed: '速度',
      hp: 'HP',
      other: '其他'
    };
    const parts = [`${labels[effect?.kind] || effect?.kind || '效果'} ${effect?.value || ''}`.trim()];
    if (effect?.target) parts.push(`(${effect.target})`);
    if (effect?.condition) parts.push(`[${effect.condition}]`);
    return parts.join(' ');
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
        heal: inferLegacyItemHeal(finalName),
        tier: 0,
        weaponType: '',
        damage: '',
        damageType: '',
        weaponProperties: [],
        range: '',
        requirements: {},
        effects: [],
        price: 0,
        presetId: '',
        source: 'legacy'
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
      heal: normalizeItemHealEffect(item.heal ?? item.effects?.heal) || inferLegacyItemHeal(finalName),
      tier: normalizeEquipmentTier(item.tier),
      weaponType: oneLine(item.weaponType || item.weapon_type, 40),
      damage: normalizeItemDamage(item.damage),
      damageType: normalizeDamageType(item.damageType || item.damage_type),
      weaponProperties: normalizeWeaponProperties(item.weaponProperties || item.weapon_properties),
      range: oneLine(item.range, 40),
      requirements: normalizeEquipmentRequirements(item.requirements),
      effects: normalizeEquipmentEffects(item.effects),
      price: clamp(intOr(item.price, 0), 0, 1000000000),
      presetId: oneLine(item.presetId || item.preset_id, 80),
      source: EQUIPMENT_SOURCES.includes(item.source) ? item.source : 'legacy'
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
    const byId = new Map(previous.filter((item) => item?.id).map((item) => [item.id, item]));
    const byName = new Map();
    for (const item of previous) {
      const key = String(item.name || '').toLowerCase();
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(item);
    }
    const used = new Set();
    return (Array.isArray(items) ? items : []).map((item) => {
      const key = String(item.name || '').toLowerCase();
      let old = item.id ? byId.get(item.id) : null;
      if (!old) {
        const group = byName.get(key) || [];
        old = group.find((candidate) => !used.has(candidate)) || null;
      }
      if (!old) return item;
      used.add(old);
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
        heal: old.heal || item.heal || '',
        tier: old.tier ?? item.tier ?? 0,
        weaponType: old.weaponType || item.weaponType || '',
        damage: old.damage || item.damage || '',
        damageType: old.damageType || item.damageType || '',
        weaponProperties: Array.isArray(old.weaponProperties)
          ? old.weaponProperties
          : (Array.isArray(item.weaponProperties) ? item.weaponProperties : []),
        range: old.range || item.range || '',
        requirements: isPlainObject(old.requirements) ? old.requirements : (item.requirements || {}),
        effects: Array.isArray(old.effects) ? old.effects : (item.effects || []),
        price: old.price ?? item.price ?? 0,
        presetId: old.presetId || item.presetId || '',
        source: old.source || item.source || ''
      };
    });
  }

  // Attack profiles are display-only. The system never adds modifiers into the
  // character sheet; the DM reads the profile and adjudicates the final roll.
  function characterAttackProfiles(ch, options) {
    const inventory = Array.isArray(ch?.inventory) ? ch.inventory : [];
    const equipped = inventory.filter((item) => item.slot === 'weapon' && item.equipped);
    const showTier = options?.showTier === true;
    const ruleset = characterRuleset(ch);
    const profiles = equipped.map((item) => {
      const properties = Array.isArray(item.weaponProperties) ? item.weaponProperties.slice() : [];
      const ranged = properties.includes('ranged') || properties.includes('ammunition');
      const ability = ruleset.id !== 'dnd5e'
        ? ''
        : (ranged || properties.includes('finesse') ? 'dex' : 'str');
      const profile = {
        id: item.id,
        name: item.name,
        damage: item.damage || '1d4',
        damageType: item.damageType || '',
        weaponType: item.weaponType || '',
        properties,
        range: item.range || (ranged ? '' : 'melee'),
        requirements: deepClone(item.requirements || {}),
        effects: deepClone(item.effects || []),
        ability
      };
      if (showTier) profile.tier = normalizeEquipmentTier(item.tier);
      return profile;
    });
    if (profiles.length) return profiles;
    const unarmed = {
      id: 'unarmed',
      name: 'Unarmed',
      damage: '1',
      damageType: 'bludgeoning',
      weaponType: '',
      properties: [],
      range: 'melee',
      requirements: {},
      effects: [],
      ability: ruleset.id === 'dnd5e' ? 'str' : ''
    };
    if (showTier) unarmed.tier = 0;
    return [unarmed];
  }

  function characterAttackLines(ch, options) {
    const profiles = characterAttackProfiles(ch, options);
    const hasWeapon = (ch?.inventory || []).some((item) => item.slot === 'weapon' && item.equipped);
    const lines = profiles.map((profile) => {
      const bits = [];
      const damage = `${profile.damage}${profile.damageType ? ` ${profile.damageType}` : ''}`;
      bits.push(damage);
      const meta = [];
      if (profile.properties.length) meta.push(profile.properties.join(', '));
      if (profile.range) meta.push(profile.range);
      if (profile.ability) meta.push(profile.ability.toUpperCase());
      if (meta.length) bits.push(`(${meta.join('; ')})`);
      const req = profile.requirements?.attributes;
      if (req && Object.keys(req).length) {
        bits.push(`需求 ${Object.entries(req).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、')}`);
      }
      const effects = (profile.effects || []).slice(0, 3).map(equipmentEffectSummary);
      if (effects.length) bits.push(`效果：${effects.join('，')}`);
      if ((profile.effects || []).length > 3) bits.push(`另有 ${profile.effects.length - 3} 条效果`);
      const tier = options?.showTier === true ? ` [DM tier ${profile.tier || 0}]` : '';
      return `- ${profile.name}${tier}: ${bits.join(' ')}`;
    });
    const legacy = Array.isArray(ch?.attacks) ? ch.attacks : [];
    if (!hasWeapon && legacy.length) {
      lines.push('- 旧攻击/天生攻击（兼容）：');
      for (const attack of legacy.slice(0, 8)) {
        lines.push(`  - ${attack.name}: ${signed(attack.bonus)} to hit, ${attack.damage}${attack.notes ? ` (${attack.notes})` : ''}`);
      }
    }
    return lines.join('\n');
  }

  function equipmentTierBand(game, ch) {
    const ruleset = characterRuleset(ch);
    const scenarioLevel = intOr(game?.scenario?.level?.min, 0);
    const level = ruleset.id === 'dnd5e'
      ? (intOr(ch?.level, 0) || scenarioLevel || 1)
      : (scenarioLevel || intOr(ch?.level, 0) || 1);
    const base = level >= 17 ? 5 : level >= 13 ? 4 : level >= 9 ? 3 : level >= 5 ? 2 : 1;
    return { base, min: Math.max(0, base - 1), max: Math.min(5, base + 1) };
  }

  function equipmentTierWarning(game, ch, tier) {
    const value = normalizeEquipmentTier(tier);
    if (!value) return '';
    const band = equipmentTierBand(game, ch);
    if (value < band.min) return `tier ${value} 低于当前等级的建议区间 ${band.min}–${band.max}`;
    if (value > band.max) return `tier ${value} 高于当前等级的建议区间 ${band.min}–${band.max}`;
    return '';
  }

  function characterRequirementStats(ch) {
    const ruleset = characterRuleset(ch);
    return ruleset.id === 'dnd5e' ? (ch?.abilities || {}) : (ch?.attributes || {});
  }

  function checkEquipmentRequirements(ch, item) {
    const requirements = isPlainObject(item?.requirements) ? item.requirements : {};
    const attributes = isPlainObject(requirements.attributes) ? requirements.attributes : {};
    const stats = characterRequirementStats(ch);
    const missing = [];
    for (const [key, value] of Object.entries(attributes)) {
      const need = intOr(value, 0);
      if (need <= 0) continue;
      const have = intOr(stats[key], 0);
      if (have < need) missing.push(`${String(key).toUpperCase()} ${have} < ${need}`);
    }
    return { ok: missing.length === 0, missing };
  }

  function syncEquipment(ch) {
    ch.equipment = (ch.inventory || []).map((item) => item.name);
  }
