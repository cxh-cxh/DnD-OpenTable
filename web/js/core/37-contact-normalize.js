// Slice: 传讯通道/传讯记录规范化. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/quests-contacts.md
  function normalizeContactKind(value) {
    const key = String(value || '').toLowerCase();
    return CONTACT_KINDS.includes(key) ? key : 'courier';
  }

  function defaultContactDirection(kind) {
    return ['telepathy', 'device'].includes(normalizeContactKind(kind)) ? 'both' : 'one_way';
  }

  function defaultContactMode(kind) {
    const normalized = normalizeContactKind(kind);
    if (['telepathy', 'device', 'signal'].includes(normalized)) return 'instant';
    if (normalized === 'rendezvous') return 'rendezvous';
    return 'travel';
  }

  function defaultContactPrivacy(kind) {
    return ['signal', 'rumor'].includes(normalizeContactKind(kind)) ? 'public' : 'private';
  }

  function normalizeContactMode(value) {
    const key = String(value || '').toLowerCase();
    return CONTACT_MODES.includes(key) ? key : 'travel';
  }

  function normalizeContactPrivacy(value) {
    const key = String(value || '').toLowerCase();
    return CONTACT_PRIVACY.includes(key) ? key : 'private';
  }

  function normalizeContactFidelity(value) {
    const key = String(value || '').toLowerCase();
    return CONTACT_FIDELITY.includes(key) ? key : 'exact';
  }

  function normalizeContactReceipt(value) {
    const key = String(value || '').toLowerCase();
    return CONTACT_RECEIPTS.includes(key) ? key : 'none';
  }

  function normalizeDispatchQuest(raw, index) {
    const q = isPlainObject(raw) ? raw : {};
    const questId = oneLine(q.questId || q.quest_id || q.id, 80);
    const rootId = oneLine(q.rootId || q.root_id || questId, 80);
    if (!questId || !rootId) return null;
    const status = QUEST_STATUSES.includes(q.status) ? q.status : 'active';
    let stages = (Array.isArray(q.stages) ? q.stages : []).slice(0, 32).map((stage, i) => {
      const s = isPlainObject(stage) ? stage : { text: stage };
      const text = normalizeItemDescription(s.text, 400);
      if (!text) return null;
      return {
        text,
        status: QUEST_STAGE_STATUSES.includes(s.status) ? s.status : 'pending'
      };
    }).filter(Boolean);
    if (status === 'completed') stages = stages.map((stage) => ({ ...stage, status: 'done' }));
    else if (status === 'failed') stages = stages.map((stage) => ({ ...stage, status: stage.status === 'done' ? 'done' : 'failed' }));
    const clock = normalizeThreadClock(q.snapshotAt || q.snapshot_at, { day: 1, minute: 480 });
    const confirmation = DISPATCH_CONFIRMATIONS.includes(q.confirmation) ? q.confirmation : 'pending';
    return {
      id: oneLine(q.id || q.snapshotId || q.snapshot_id, 80) || `snap-${index + 1}`,
      questId,
      rootId,
      title: oneLine(q.title, 160) || questId,
      objective: truncate(String(q.objective || ''), 600),
      giver: oneLine(q.giver, 120),
      reward: oneLine(q.reward, 160),
      category: inferQuestCategory({ category: q.category, giver: q.giver, status }),
      status,
      stages,
      parallel: !!q.parallel,
      xp: Math.max(0, intOr(q.xp, 0)),
      xpScope: XP_SCOPES.includes(q.xpScope) ? q.xpScope : 'party',
      sessions: uniqueStrings(q.sessions, 12, 80),
      snapshotAt: { ...clock, label: worldClockText(clock) },
      sourceThreadId: oneLine(q.sourceThreadId || q.source_thread_id, 80),
      sourceThreadName: oneLine(q.sourceThreadName || q.source_thread_name, 120),
      sourceQuestUpdatedAt: oneLine(q.sourceQuestUpdatedAt || q.source_quest_updated_at, 40),
      targetQuestId: oneLine(q.targetQuestId || q.target_quest_id, 80),
      confirmation,
      resolvedAt: oneLine(q.resolvedAt, 40),
      resolvedBy: oneLine(q.resolvedBy, 80),
      note: truncate(String(q.note || ''), 600),
      conflicts: Array.isArray(q.conflicts) ? deepClone(q.conflicts).slice(0, 12) : []
    };
  }

  function normalizeLink(raw, index) {
    const l = isPlainObject(raw) ? raw : {};
    const a = oneLine(l.a || l.fromCharacterId || l.from_character_id, 80);
    const b = oneLine(l.b || l.toCharacterId || l.to_character_id, 80);
    if (!a || !b) return null;
    const kind = normalizeContactKind(l.kind);
    const direction = CONTACT_DIRECTIONS.includes(l.direction) ? l.direction : defaultContactDirection(kind);
    const mode = l.mode ? normalizeContactMode(l.mode) : defaultContactMode(kind);
    const status = CONTACT_STATUSES.includes(l.status) ? l.status : 'open';
    return {
      id: oneLine(l.id || l.linkId || l.link_id, 80) || `link-${index + 1}`,
      a,
      b,
      kind,
      direction,
      mode,
      delayMinutes: clamp(intOr(l.delayMinutes ?? l.delay_minutes, mode === 'instant' ? 0 : 60), 0, 10080),
      privacy: l.privacy ? normalizeContactPrivacy(l.privacy) : defaultContactPrivacy(kind),
      fidelity: normalizeContactFidelity(l.fidelity),
      receipt: normalizeContactReceipt(l.receipt),
      conditions: truncate(String(l.conditions || ''), 800),
      requiresItemA: oneLine(l.requiresItemA || l.requires_item_a, 120),
      requiresItemB: oneLine(l.requiresItemB || l.requires_item_b, 120),
      status,
      notes: truncate(String(l.notes || ''), 1200),
      createdAt: oneLine(l.createdAt, 40) || nowIso(),
      updatedAt: oneLine(l.updatedAt, 40) || nowIso()
    };
  }

  function normalizeLinks(raw) {
    const out = [];
    const ids = new Set();
    for (const value of Array.isArray(raw) ? raw : []) {
      const link = normalizeLink(value, out.length);
      if (!link || ids.has(link.id)) continue;
      ids.add(link.id);
      out.push(link);
      if (out.length >= MAX_LINKS) break;
    }
    return out;
  }

  function normalizeDispatch(raw, index) {
    const d = isPlainObject(raw) ? raw : {};
    const fromCharacterId = oneLine(d.fromCharacterId || d.from_character_id || d.from, 80);
    const toCharacterId = oneLine(d.toCharacterId || d.to_character_id || d.to, 80);
    if (!fromCharacterId || !toCharacterId) return null;
    let status = DISPATCH_STATUSES.includes(d.status) ? d.status : (d.deliveredAt ? 'delivered' : 'queued');
    const sentAt = normalizeThreadClock(d.sentAt || d.sent_at, { day: 1, minute: 480 });
    const deliverAt = normalizeThreadClock(d.deliverAt || d.deliver_at, sentAt);
    const snapshots = (Array.isArray(d.questSnapshots || d.quests || d.snapshots) ? (d.questSnapshots || d.quests || d.snapshots) : [])
      .slice(0, MAX_DISPATCH_QUESTS)
      .map((snapshot, i) => normalizeDispatchQuest(snapshot, i))
      .filter(Boolean);
    if (status === 'delivered' && snapshots.every((snapshot) => snapshot.confirmation !== 'pending')) {
      status = 'resolved';
    }
    return {
      id: oneLine(d.id || d.dispatchId || d.dispatch_id, 80) || `dsp-${index + 1}`,
      linkId: oneLine(d.linkId || d.link_id, 80),
      fromCharacterId,
      toCharacterId,
      fromThreadId: oneLine(d.fromThreadId || d.from_thread_id, 80),
      toThreadId: oneLine(d.toThreadId || d.to_thread_id, 80),
      rendezvousThreadId: oneLine(d.rendezvousThreadId || d.rendezvous_thread_id, 80),
      body: truncate(String(d.body ?? d.text ?? ''), MAX_DISPATCH_BODY),
      questSnapshots: snapshots,
      status,
      sentAt: { ...sentAt, label: worldClockText(sentAt) },
      deliverAt: { ...deliverAt, label: worldClockText(deliverAt) },
      sentCycle: Math.max(0, intOr(d.sentCycle || d.sent_cycle, 0)),
      deliveredAt: oneLine(d.deliveredAt, 40),
      deliveredClock: d.deliveredClock
        ? (() => {
            const clock = normalizeThreadClock(d.deliveredClock, deliverAt);
            return { ...clock, label: worldClockText(clock) };
          })()
        : null,
      resolvedAt: oneLine(d.resolvedAt, 40),
      senderWitnesses: uniqueStrings(d.senderWitnesses || d.sender_witnesses, 80, 80).length
        ? uniqueStrings(d.senderWitnesses || d.sender_witnesses, 80, 80)
        : [fromCharacterId],
      recipientWitnesses: uniqueStrings(d.recipientWitnesses || d.recipient_witnesses, 80, 80).length
        ? uniqueStrings(d.recipientWitnesses || d.recipient_witnesses, 80, 80)
        : [toCharacterId],
      anonymous: !!d.anonymous,
      trueSender: oneLine(d.trueSender || d.true_sender, 80),
      fidelity: normalizeContactFidelity(d.fidelity),
      privacy: normalizeContactPrivacy(d.privacy),
      stale: !!d.stale,
      notes: truncate(String(d.notes || ''), 1200),
      createdAt: oneLine(d.createdAt, 40) || nowIso(),
      updatedAt: oneLine(d.updatedAt, 40) || nowIso()
    };
  }

  function normalizeDispatches(raw) {
    const out = [];
    const ids = new Set();
    for (const value of Array.isArray(raw) ? raw : []) {
      const dispatch = normalizeDispatch(value, out.length);
      if (!dispatch || ids.has(dispatch.id)) continue;
      ids.add(dispatch.id);
      out.push(dispatch);
      if (out.length >= MAX_DISPATCHES) break;
    }
    return out;
  }
