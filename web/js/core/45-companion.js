// Slice: NPC companion lifecycle, offstage archive and lightweight NPC mirror. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/companions.md
  const COMPANION_LOYALTIES = ['loyal', 'steady', 'wavering', 'hostile'];
  const COMPANION_HISTORY_KINDS = ['join', 'battle', 'leave', 'note'];

  function companionLoyaltyLabel(loyalty) {
    return {
      loyal: '忠诚',
      steady: '稳定合作',
      wavering: '动摇',
      hostile: '敌对/随时可能背叛'
    }[loyalty] || '稳定合作';
  }

  function normalizeCompanionMeta(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const clock = normalizeThreadClock(
      fallbackClock || raw.joinedAt || { day: 1, minute: 480 },
      { day: 1, minute: 480 }
    );
    const history = [];
    for (const value of (Array.isArray(raw.history) ? raw.history.slice(-20) : [])) {
      if (!isPlainObject(value)) continue;
      const kind = COMPANION_HISTORY_KINDS.includes(value.kind) ? value.kind : 'note';
      const text = truncate(String(value.text || ''), 300);
      if (!text) continue;
      history.push({
        at: normalizeThreadClock(value.at, clock),
        kind,
        text,
        key: oneLine(value.key, 120)
      });
    }
    return {
      loyalty: COMPANION_LOYALTIES.includes(raw.loyalty) ? raw.loyalty : 'steady',
      bond: truncate(String(raw.bond || ''), 600),
      questIds: uniqueStrings(raw.questIds, 12, 80),
      publicNote: truncate(String(raw.publicNote || ''), 600),
      dmNote: truncate(String(raw.dmNote || ''), 2000),
      joinedAt: normalizeThreadClock(raw.joinedAt, clock),
      joinedLocation: oneLine(raw.joinedLocation, 160),
      source: ['npc', 'created', 'restored'].includes(raw.source) ? raw.source : 'created',
      npcId: oneLine(raw.npcId, 80),
      history
    };
  }

  function normalizeOffstageCharacters(raw, game) {
    const out = {};
    const characters = isPlainObject(game?.characters) ? game.characters : {};
    for (const [key, value] of Object.entries(isPlainObject(raw) ? raw : {})) {
      if (!isPlainObject(value) || !isPlainObject(value.character)) continue;
      const id = slugify(key || value.character.id || '');
      if (!id || characters[id]) continue;
      const character = normalizeCharacter({ ...value.character, id });
      const offstage = isPlainObject(value.offstage) ? value.offstage : {};
      out[id] = {
        character,
        player: { controller: 'dm', enabled: false, api: null },
        survival: isPlainObject(value.survival) ? deepClone(value.survival) : null,
        readings: isPlainObject(value.readings) ? deepClone(value.readings) : null,
        plan: isPlainObject(value.plan) ? deepClone(value.plan) : null,
        memories: (Array.isArray(value.memories) ? value.memories : [])
          .filter((memory) => isPlainObject(memory) && memory.characterId === id)
          .slice(0, 200),
        archivedAt: oneLine(value.archivedAt, 40) || nowIso(),
        offstage: {
          reason: ['dismissed', 'fled', 'betrayed', 'dead', 'captured', 'other'].includes(offstage.reason)
            ? offstage.reason
            : 'other',
          note: truncate(String(offstage.note || ''), 2000),
          location: oneLine(offstage.location, 160),
          threadId: oneLine(offstage.threadId, 80),
          inScene: offstage.inScene === true,
          attitude: oneLine(offstage.attitude, 40) || 'neutral',
          at: normalizeThreadClock(offstage.at, { day: 1, minute: 480 })
        }
      };
    }
    return out;
  }
