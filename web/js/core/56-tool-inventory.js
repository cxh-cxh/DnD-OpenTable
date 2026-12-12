// Slice: 背包提示、toolInventory. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/inventory.md
  function isInfoItem(item) {
    const tags = (item.tags || []).join(' ');
    return /信息|地图|笔记|手札|密码|线索|信件|文书|日志/.test(tags) || /\n/.test(item.description || '');
  }

  // "柜印提单" and "柜印提单（驮骡）" are the same physical information item
  // unless the DM explicitly asks for a separate copy. Stripping trailing
  // parentheticals catches the near-duplicate that the exact-name guard missed.
  function inventoryInfoBaseName(name) {
    let out = String(name == null ? '' : name).trim().toLowerCase();
    let previous;
    do {
      previous = out;
      out = out.replace(/\s*[（(][^（）()]*[）)]\s*$/u, '').trim();
    } while (out && out !== previous);
    return out;
  }

  function inventoryLine(item, options) {
    const slot = item.slot ? ` [${ITEM_SLOT_LABELS[item.slot] || item.slot}]` : '';
    const tier = options?.showTier && item.tier ? ` [DM tier ${item.tier}]` : '';
    const tags = (item.tags || []).length ? ` [${item.tags.join(', ')}]` : '';
    const equipped = item.equipped ? ' (equipped)' : '';
    const effects = [];
    if (item.heal) effects.push(`恢复 ${item.heal} HP`);
    if (options?.showSurvivalEffects) {
      if (item.satiety) effects.push(`饱腹 +${item.satiety}`);
      if (item.energy) effects.push(`精力 +${item.energy}`);
    }
    const equipment = [];
    if (item.damage) equipment.push(`${item.damage}${item.damageType ? ` ${item.damageType}` : ''}`);
    if (item.weaponProperties?.length) equipment.push(item.weaponProperties.join(', '));
    if (item.range) equipment.push(item.range);
    if (item.requirements?.attributes && Object.keys(item.requirements.attributes).length) {
      equipment.push(`需求 ${Object.entries(item.requirements.attributes).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、')}`);
    }
    const itemEffects = (item.effects || []).slice(0, 3).map(equipmentEffectSummary);
    if (itemEffects.length) {
      equipment.push(`效果：${itemEffects.join('，')}`);
      if ((item.effects || []).length > 3) equipment.push(`另有 ${item.effects.length - 3} 条效果`);
    }
    const equipmentText = equipment.length ? `（${equipment.join('；')}）` : '';
    const effectText = effects.length ? ` [${effects.join(', ')}]` : '';
    const description = item.description ? ` — ${item.description}` : '';
    const updates = (item.updates || []).map((update) => `\n  - [${UPDATE_KIND_LABELS[update.kind] || update.kind}] ${update.text}`).join('');
    const quantity = item.quantity > 1 ? ` ×${item.quantity}` : '';
    return `- ${item.id} | ${item.name}${quantity}${slot}${tier}${equipped}${tags}${equipmentText}${effectText}${description}${updates}`;
  }

  const INVENTORY_NOTICE_ICONS = {
    add: '＋',
    remove: '−',
    consume: '−',
    update: '✎',
    annotate: '✎',
    equip: '◆',
    unequip: '◇',
    transfer: '⇄',
    handover: '⇄'
  };

  function pushInventoryChatEvent(game, event) {
    const kind = String(event?.kind || '').trim();
    const itemName = oneLine(event?.itemName, MAX_ITEM_NAME);
    const characterName = oneLine(event?.characterName, 120);
    if (!itemName || !characterName || !INVENTORY_NOTICE_ICONS[kind]) return null;
    const otherName = oneLine(event?.otherName, 120);
    const quantity = Number.isInteger(event?.quantity) && event.quantity > 0 ? event.quantity : 0;
    const remaining = Number.isInteger(event?.remaining) && event.remaining > 0 ? event.remaining : 0;
    const countText = quantity > 1 ? `×${quantity}` : '';
    const consumeCountText = quantity > 1 || remaining > 0 ? `×${quantity || 1}` : '';
    const remainingText = remaining > 0 ? `（剩余 ${remaining}）` : '';
    const heal = event?.heal && Number.isFinite(Number(event.heal.healed))
      ? {
          amount: Math.max(0, intOr(event.heal.amount, 0)),
          healed: Math.max(0, intOr(event.heal.healed, 0)),
          current: Math.max(0, intOr(event.heal.current, 0)),
          max: Math.max(0, intOr(event.heal.max, 0))
        }
      : null;
    const healText = heal ? `，恢复 ${heal.healed} HP（${heal.current}/${heal.max}）` : '';
    const text = kind === 'add'
      ? `${characterName} 获得了「${itemName}」${countText}`
      : kind === 'remove'
        ? `${characterName} 失去了「${itemName}」${countText}`
        : kind === 'consume'
          ? `${characterName} 消耗了「${itemName}」${consumeCountText}${remainingText}${healText}`
          : kind === 'update'
            ? `${characterName} 的「${itemName}」已更新`
            : kind === 'annotate'
              ? `${characterName} 的「${itemName}」记录了新信息`
              : kind === 'equip'
                ? `${characterName} 装备了「${itemName}」`
                : kind === 'unequip'
                  ? `${characterName} 卸下了「${itemName}」`
                  : kind === 'transfer'
                    ? `${otherName || '队友'} 从 ${characterName} 处获得了「${itemName}」${countText}`
                    : `${characterName} 将「${itemName}」${countText}${countText ? ' ' : ''}交给了 ${otherName || 'NPC'}`;
    return pushChat(game, {
      role: 'inventory',
      author: 'inventory',
      threadId: event.threadId || game.state.activeThreadId || 'main',
      text,
      meta: {
        event: kind,
        itemId: oneLine(event.itemId, 80),
        itemName,
        quantity: quantity || undefined,
        remaining: remaining || undefined,
        characterId: oneLine(event.characterId, 80),
        characterName,
        otherCharacterId: oneLine(event.otherCharacterId, 80),
        otherName,
        heal: heal || undefined
      }
    });
  }

  function toolInventory(game, args, ctx) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    const present = new Set(thread?.present || []);
    if (action === 'list') {
      const ids = args.character_id
        ? [slugify(args.character_id)]
        : (thread ? thread.present : (game.state.party.length ? game.state.party : Object.keys(game.characters)));
      if (thread && args.character_id && !present.has(slugify(args.character_id))) {
        throw new Error(`character is not in the current line (${thread.name})`);
      }
      return toolResult(true, ids.map((id) => {
        const ch = game.characters[id];
        if (!ch) return `${id}: missing character`;
        const items = ch.inventory || [];
        const showSurvivalEffects = survivalEnabled(game);
        return `${ch.id} (${ch.name}) — ${items.length} items\n${items.length ? items.map((item) => inventoryLine(item, { showSurvivalEffects, showTier: true })).join('\n') : '  (empty)'}`;
      }).join('\n\n'));
    }

    const ch = characterById(game, args.character_id);
    const ensurePresent = (id) => {
      if (!thread) return true;
      if (present.has(id)) return true;
      if (characterThread(game, id)) return false;
      thread.present.push(id);
      present.add(id);
      return true;
    };
    if (!ensurePresent(ch.id)) {
      throw new Error(`${ch.name} is not in the current line (${thread.name}); inventory changes must happen in their scene`);
    }
    const findItem = () => {
      const id = String(args.item_id || '').trim();
      if (id) {
        const byId = (ch.inventory || []).find((item) => item.id === id);
        if (byId) return byId;
      }
      const name = String(args.item_name || '').trim().toLowerCase();
      return name ? (ch.inventory || []).find((item) => String(item.name).toLowerCase() === name) : null;
    };

    if (action === 'add') {
      if (!Array.isArray(ch.inventory)) ch.inventory = [];
      const presetId = oneLine(args.preset_id, 80);
      let preset = null;
      let presetSlug = '';
      let presetAward = null;
      if (presetId) {
        presetSlug = slugify(presetId);
        if (!presetSlug) throw new Error(`invalid preset_id: ${presetId}`);
        const presetPath = `world/items/${presetSlug}.md`;
        const presetFile = worldFileByPath(game, presetPath);
        if (!presetFile) throw new Error(`预设物品不存在：${presetPath}；先用 world_read 或 world_index kind=item 查看`);
        if (presetFile.archived === true) throw new Error(`预设物品已归档：${presetPath}`);
        if (!isPlainObject(presetFile.meta?.item)) throw new Error(`预设物品缺少 meta.item：${presetPath}`);
        const spawn = isPlainObject(presetFile.meta.spawn) ? presetFile.meta.spawn : {};
        game.state.lootAwards = isPlainObject(game.state.lootAwards) ? game.state.lootAwards : {};
        presetAward = game.state.lootAwards[presetSlug] || null;
        if (spawn.once !== false && presetAward) {
          throw new Error(`预设物品 ${presetSlug} 已发放（${presetAward.at || '未知时间'} → ${presetAward.to || '未知角色'}）；once:false 才可重复发放，或改用自定义 add`);
        }
        preset = presetFile.meta.item;
      }
      const quantityProvided = args.quantity !== undefined;
      const quantity = preset ? 1 : (quantityProvided ? Number(args.quantity) : 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
        throw new Error(`quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}`);
      }
      const book = !preset && args.book_id ? bookById(game, args.book_id) : null;
      if (args.book_id && !preset && !book) throw new Error(`book not found: ${args.book_id}`);
      const requirementProblem = validateEquipmentRequirementsInput(preset ? preset.requirements : args.requirements, ch);
      if (requirementProblem) {
        throw new Error(preset ? `预设物品 ${presetSlug} 的 requirements 无效：${requirementProblem}` : requirementProblem);
      }
      const effectsProblem = validateEquipmentEffectsInput(preset ? preset.effects : args.effects);
      if (effectsProblem) {
        throw new Error(preset ? `预设物品 ${presetSlug} 的 effects 无效：${effectsProblem}` : effectsProblem);
      }
      if (preset && preset.damage && !normalizeItemDamage(preset.damage)) {
        throw new Error(`预设物品 ${presetSlug} 的 damage 不是合法骰式：${preset.damage}`);
      }
      const item = preset
        ? normalizeInventoryItem({
            ...preset,
            quantity: 1,
            equipped: false,
            presetId: presetSlug,
            source: 'scenario'
          })
        : normalizeInventoryItem({
            name: args.name || book?.title,
            quantity: quantityProvided ? quantity : undefined,
            tags: args.tags ?? (book ? ['书籍', ...book.tags] : undefined),
            slot: args.slot,
            description: args.description ?? book?.description,
            bookId: book?.id,
            satiety: args.satiety,
            energy: args.energy,
            heal: args.heal,
            tier: args.tier,
            weaponType: args.weapon_type,
            damage: args.damage,
            damageType: args.damage_type,
            weaponProperties: args.weapon_properties,
            range: args.range,
            requirements: args.requirements,
            effects: args.effects,
            price: args.price,
            source: 'dm'
          });
      if (!item) throw new Error(preset ? '预设物品缺少 name' : 'name is required');
      if (!preset && args.damage !== undefined && oneLine(args.damage, 40) && !item.damage) {
        throw new Error('damage must be a dice expression like 1d8 or 1d8+2');
      }
      if (args.heal !== undefined && !item.heal) {
        throw new Error('heal must be a dice expression like 2d4+2 or a number');
      }
      const addedQuantity = preset ? 1 : (quantityProvided ? quantity : item.quantity);
      if ((item.slot || item.bookId) && addedQuantity > 1) {
        throw new Error('equipment and books cannot stack; add quantity 1 or separate entries');
      }
      const existing = findStack(ch.inventory, item);
      if (!existing && args.duplicate !== true) {
        const infoItem = (entry) => (entry.tags || []).some((tag) => String(tag).toLowerCase() === '信息');
        const itemName = String(item.name).toLowerCase();
        const itemBase = inventoryInfoBaseName(item.name);
        const sameNameInfo = (ch.inventory || []).find((entry) => {
          if (!(infoItem(entry) || infoItem(item))) return false;
          const entryName = String(entry.name || '').toLowerCase();
          return entryName === itemName
            || (itemBase && inventoryInfoBaseName(entry.name) === itemBase);
        });
        if (sameNameInfo) {
          throw new Error(`${ch.name} already has the information item "${sameNameInfo.name}" (${sameNameInfo.id}); use inventory update/annotate for new information, or pass duplicate:true for a separate physical copy`);
        }
      }
      if ((!existing || existing.quantity >= MAX_ITEM_QUANTITY) && ch.inventory.length >= MAX_INVENTORY_ITEMS) {
        throw new Error(`${ch.name} already has ${MAX_INVENTORY_ITEMS} items`);
      }
      item.id = uid('item');
      const stored = addItemToStack(ch.inventory, item);
      if (presetSlug) {
        game.state.lootAwards[presetSlug] = {
          at: nowIso(),
          to: ch.id,
          itemId: stored.id,
          count: intOr(presetAward?.count, 0) + 1
        };
      }
      syncEquipment(ch);
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: 'add',
        threadId: thread?.id,
        itemId: stored.id,
        itemName: stored.name,
        quantity: addedQuantity,
        remaining: stored.quantity,
        characterId: ch.id,
        characterName: ch.name
      });
      const tierWarning = equipmentTierWarning(game, ch, stored.tier);
      const warningText = tierWarning ? `；节奏提示：${tierWarning}` : '';
      if (tierWarning) {
        appendWorldLog(game, {
          kind: 'other',
          summary: `[装备节奏] ${ch.name} 获得 ${stored.name}：${tierWarning}`,
          actors: [ch.id],
          tags: ['equipment', 'tier']
        });
      }
      return toolResult(true, `added ${inventoryLine(stored, { showSurvivalEffects: survivalEnabled(game), showTier: true })} to ${ch.name} (${ch.inventory.length} items)${warningText}`);
    }

    const item = findItem();
    if (!item) throw new Error(`item not found on ${ch.name}: ${args.item_id || args.item_name || '(none)'}`);

    if (action === 'update') {
      const requirementProblem = validateEquipmentRequirementsInput(args.requirements, ch);
      if (requirementProblem) throw new Error(requirementProblem);
      const effectsProblem = validateEquipmentEffectsInput(args.effects);
      if (effectsProblem) throw new Error(effectsProblem);
      const before = JSON.stringify(item);
      let tierWarning = '';
      if (args.name !== undefined) {
        const name = oneLine(args.name, MAX_ITEM_NAME);
        if (!name) throw new Error('item name cannot be empty');
        if (name !== item.name) item.icon = '';
        item.name = name;
      }
      if (args.tags !== undefined) item.tags = normalizeItemTags(args.tags);
      if (args.slot !== undefined) {
        item.slot = normalizeItemSlot(args.slot) || inferItemSlot(item.name, item.tags);
        if (!item.slot) item.equipped = false;
      } else if (!item.slot) {
        item.slot = inferItemSlot(item.name, item.tags);
      }
      if (args.description !== undefined) item.description = normalizeItemDescription(args.description, MAX_ITEM_DESCRIPTION);
      if (args.satiety !== undefined) item.satiety = normalizeItemSurvivalEffect(args.satiety);
      if (args.energy !== undefined) item.energy = normalizeItemSurvivalEffect(args.energy);
      if (args.heal !== undefined) {
        const heal = normalizeItemHealEffect(args.heal);
        if (!heal) throw new Error('heal must be a dice expression like 2d4+2 or a number');
        item.heal = heal;
      }
      if (args.tier !== undefined) item.tier = normalizeEquipmentTier(args.tier);
      if (args.weapon_type !== undefined) item.weaponType = oneLine(args.weapon_type, 40);
      if (args.damage !== undefined) {
        const damage = normalizeItemDamage(args.damage);
        if (oneLine(args.damage, 40) && !damage) {
          throw new Error('damage must be a dice expression like 1d8 or 1d8+2');
        }
        item.damage = damage;
      }
      if (args.damage_type !== undefined) item.damageType = normalizeDamageType(args.damage_type);
      if (args.weapon_properties !== undefined) item.weaponProperties = normalizeWeaponProperties(args.weapon_properties);
      if (args.range !== undefined) item.range = oneLine(args.range, 40);
      if (args.requirements !== undefined) item.requirements = normalizeEquipmentRequirements(args.requirements);
      if (args.effects !== undefined) item.effects = normalizeEquipmentEffects(args.effects);
      if (args.price !== undefined) item.price = clamp(intOr(args.price, 0), 0, 1000000000);
      if (args.tier !== undefined) tierWarning = equipmentTierWarning(game, ch, item.tier);
      if (args.quantity !== undefined) {
        const quantity = Number(args.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
          throw new Error(`quantity must be an integer between 1 and ${MAX_ITEM_QUANTITY}`);
        }
        if ((item.slot || item.bookId) && quantity > 1) {
          throw new Error('equipment and books cannot stack; quantity must be 1');
        }
        item.quantity = quantity;
      }
      if (args.book_id !== undefined) {
        const bookId = oneLine(args.book_id, 80);
        if (bookId && !bookById(game, bookId)) throw new Error(`book not found: ${bookId}`);
        if (item.bookId && item.bookId !== bookId) {
          interruptReadingSessionsForItem(game, item.id, 'interrupt', thread?.clock, 'book link changed');
        }
        item.bookId = bookId;
      }
      if (JSON.stringify(item) === before) {
        return toolResult(true, `no changes to ${item.name} on ${ch.name}`);
      }
      syncEquipment(ch);
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: 'update',
        threadId: thread?.id,
        itemId: item.id,
        itemName: item.name,
        characterId: ch.id,
        characterName: ch.name
      });
      if (tierWarning) {
        appendWorldLog(game, {
          kind: 'other',
          summary: `[装备节奏] ${ch.name} 的 ${item.name}：${tierWarning}`,
          actors: [ch.id],
          tags: ['equipment', 'tier']
        });
      }
      const warningText = tierWarning ? `；节奏提示：${tierWarning}` : '';
      return toolResult(true, `updated ${inventoryLine(item, { showSurvivalEffects: survivalEnabled(game), showTier: true })} on ${ch.name}${warningText}`);
    }

    if (action === 'annotate') {
      const text = normalizeItemDescription(args.text || args.description || args.note, MAX_UPDATE_TEXT);
      if (!text) throw new Error('annotate requires text');
      if ((item.updates || []).length >= MAX_ITEM_UPDATES) {
        throw new Error(`${item.name} already has ${MAX_ITEM_UPDATES} updates; consolidate the note or create a new item`);
      }
      const kind = normalizeUpdateKind(args.kind || args.source);
      item.updates = normalizeItemUpdates([...(item.updates || []), { kind, text, at: nowIso() }]);
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: 'annotate',
        threadId: thread?.id,
        itemId: item.id,
        itemName: item.name,
        characterId: ch.id,
        characterName: ch.name
      });
      return toolResult(true, `annotated ${item.name} on ${ch.name} [${UPDATE_KIND_LABELS[kind]}]: ${text}`);
    }

    if (action === 'equip' || action === 'unequip') {
      if (!item.slot) throw new Error(`${item.name} is not equippable; add a slot (weapon/armor/shield/accessory) first`);
      const wantEquipped = action === 'equip';
      if (item.equipped === wantEquipped) {
        return toolResult(true, `${item.name} is already ${wantEquipped ? 'equipped' : 'unequipped'} on ${ch.name}`);
      }
      let forceNote = '';
      if (wantEquipped) {
        const check = checkEquipmentRequirements(ch, item);
        if (!check.ok) {
          if (args.force !== true) {
            throw new Error(`${ch.name} does not meet ${item.name} requirements: ${check.missing.join(', ')}；普通装备请先提升属性，特殊情况才用 force:true 加 note 覆盖`);
          }
          const note = oneLine(args.note, 300);
          if (!note) throw new Error('force equip requires a note explaining the override');
          appendWorldLog(game, {
            kind: 'other',
            summary: `[装备覆盖] ${ch.name} 强制装备 ${item.name}（${check.missing.join(', ')}）：${note}`,
            actors: [ch.id],
            tags: ['equipment', 'force']
          });
          forceNote = `（已强制装备：${note}）`;
        }
      }
      item.equipped = wantEquipped;
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: action,
        threadId: thread?.id,
        itemId: item.id,
        itemName: item.name,
        characterId: ch.id,
        characterName: ch.name
      });
      return toolResult(true, `${action === 'equip' ? 'equipped' : 'unequipped'} ${item.name} on ${ch.name}; inventory marks updated${forceNote}`);
    }

    if (action === 'remove' || action === 'consume') {
      const count = args.count === undefined
        ? (action === 'consume' ? 1 : item.quantity)
        : Number(args.count);
      if (!Number.isInteger(count) || count < 1) {
        throw new Error('count must be a positive integer');
      }
      if (count > item.quantity) {
        throw new Error(`only ${item.quantity} ${item.name} left on ${ch.name}`);
      }
      let healResult = null;
      if (action === 'consume' && item.heal) {
        if (count !== 1) throw new Error('healing items must be consumed one at a time');
        let amount;
        if (args.heal !== undefined && args.heal !== null && args.heal !== '') {
          amount = Number(args.heal);
          if (!Number.isFinite(amount) || amount < 0) {
            throw new Error('heal must be the pre-rolled healing amount (a non-negative integer)');
          }
          amount = Math.trunc(amount);
        } else if (/^\d+$/.test(item.heal)) {
          amount = Number(item.heal);
        } else {
          // Dice are DM-owned: the system must not roll item effects on its own.
          throw new Error(`this healing item uses dice (${item.heal}); call roll_dice first, then consume with the rolled heal amount`);
        }
        healResult = { amount };
      } else if (action === 'consume' && args.heal !== undefined) {
        throw new Error('this item has no healing effect; add heal to the item first');
      }
      const remaining = item.quantity - count;
      if (remaining > 0) {
        item.quantity = remaining;
      } else {
        if (item.bookId) {
          interruptReadingSessionsForItem(game, item.id, 'interrupt', thread?.clock, 'book left the reader\'s possession');
        }
        ch.inventory = (ch.inventory || []).filter((entry) => entry.id !== item.id);
      }
      syncEquipment(ch);
      let survivalNote = '';
      if (action === 'consume' && survivalEnabled(game) && (item.satiety || item.energy)) {
        const recovery = recoverSurvival(game, ch.id, {
          satiety: (item.satiety || 0) * count,
          energy: (item.energy || 0) * count
        }, survivalClockFor(game, ch.id));
        refreshWaitInterruptAt(game, ch.id);
        if (recovery && (recovery.satiety || recovery.energy)) {
          survivalNote = `；饱腹 ${recovery.satiety >= 0 ? '+' : ''}${Math.round(recovery.satiety)}，精力 ${recovery.energy >= 0 ? '+' : ''}${Math.round(recovery.energy)}`;
        }
      }
      if (healResult) {
        const applied = applyHeal(ch, healResult.amount);
        healResult = {
          ...healResult,
          healed: applied.healed,
          current: applied.current,
          max: applied.max
        };
      }
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: action,
        threadId: thread?.id,
        itemId: item.id,
        itemName: item.name,
        quantity: count,
        remaining,
        characterId: ch.id,
        characterName: ch.name,
        heal: healResult || undefined
      });
      const verb = action === 'consume' ? 'consumed' : 'removed';
      const reason = args.reason ? ` (${args.reason})` : '';
      const countText = count > 1 ? ` ×${count}` : '';
      const left = remaining > 0 ? `${remaining} left` : `${ch.inventory.length} items left`;
      const healNote = healResult ? `；恢复 ${healResult.healed} HP（${healResult.current}/${healResult.max}）` : '';
      const healGuard = healResult ? '；治疗已由系统结算，不要再调用 character heal' : '';
      return toolResult(true, `${verb} ${item.name}${countText} from ${ch.name}${reason}; ${left}${survivalNote}${healNote}${healGuard}`);
    }

    if (action === 'transfer') {
      const toId = String(args.to_character_id || '').trim();
      const toNpc = String(args.to_npc || '').trim();
      if (!toId && !toNpc) throw new Error('transfer requires to_character_id or to_npc');
      const count = args.count === undefined ? item.quantity : Number(args.count);
      if (!Number.isInteger(count) || count < 1) {
        throw new Error('count must be a positive integer');
      }
      if (count > item.quantity) {
        throw new Error(`only ${item.quantity} ${item.name} left on ${ch.name}`);
      }
      const remaining = item.quantity - count;
      const countText = count > 1 ? ` ×${count}` : '';
      if (toId) {
        const to = characterById(game, toId);
        if (to.id === ch.id) throw new Error('cannot transfer an item to the same character');
        if (!ensurePresent(to.id)) {
          throw new Error(`${to.name} is not in the current line (${thread.name}); items cannot move across lines without an in-world channel`);
        }
        if (!Array.isArray(to.inventory)) to.inventory = [];
        const targetStack = findStack(to.inventory, item);
        if ((!targetStack || targetStack.quantity >= MAX_ITEM_QUANTITY) && to.inventory.length >= MAX_INVENTORY_ITEMS) {
          throw new Error(`${to.name} already has ${MAX_INVENTORY_ITEMS} items`);
        }
        if (item.bookId && remaining === 0) {
          interruptReadingSessionsForItem(game, item.id, 'interrupt', thread?.clock, 'book left the reader\'s possession');
        }
        if (remaining > 0) item.quantity = remaining;
        else ch.inventory = (ch.inventory || []).filter((entry) => entry.id !== item.id);
        const moved = { ...item, quantity: count, equipped: false };
        if (to.inventory.some((entry) => entry.id === moved.id)) moved.id = uid('item');
        const stored = addItemToStack(to.inventory, moved);
        syncEquipment(ch);
        syncEquipment(to);
        touchGame(game);
        pushInventoryChatEvent(game, {
          kind: 'transfer',
          threadId: thread?.id,
          itemId: stored.id,
          itemName: item.name,
          quantity: count,
          remaining,
          characterId: ch.id,
          characterName: ch.name,
          otherCharacterId: to.id,
          otherName: to.name
        });
        return toolResult(true, `transferred ${item.name}${countText} from ${ch.name} to ${to.name} (${to.id}); only valid if both were in the same scene`);
      }
      const npc = (game.state.npcs || []).find((entry) => entry.id === slugify(toNpc) || String(entry.name).toLowerCase() === toNpc.toLowerCase());
      if (npc?.inScene && npc.threadId && thread && npc.threadId !== thread.id) {
        throw new Error(`${npc.name} is in another line (${npc.threadId}); items cannot move across lines without an in-world channel`);
      }
      if (item.bookId && remaining === 0) {
        interruptReadingSessionsForItem(game, item.id, 'interrupt', thread?.clock, 'book left the reader\'s possession');
      }
      if (remaining > 0) item.quantity = remaining;
      else ch.inventory = (ch.inventory || []).filter((entry) => entry.id !== item.id);
      syncEquipment(ch);
      touchGame(game);
      pushInventoryChatEvent(game, {
        kind: 'handover',
        threadId: thread?.id,
        itemId: item.id,
        itemName: item.name,
        quantity: count,
        remaining,
        characterId: ch.id,
        characterName: ch.name,
        otherName: npc?.name || toNpc
      });
      return toolResult(true, `transferred ${item.name}${countText} from ${ch.name} to NPC ${toNpc}; only valid if both were in the same scene`);
    }

    throw new Error(`unknown inventory action: ${action}`);
  }
