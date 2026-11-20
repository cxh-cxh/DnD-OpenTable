// Slice: 通用工具、时间/时钟工具、meta 检测. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/turn-and-meta.md
  /* ------------------------------------------------------------------ */
  /* Utilities                                                          */
  /* ------------------------------------------------------------------ */

  function nowIso() {
    return new Date().toISOString();
  }

  function uuid() {
    const c = global.crypto || globalThis.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    // RFC-4122-ish fallback (tests / very old browsers).
    const bytes = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function uid(prefix) {
    return `${prefix || 'id'}_${uuid().replace(/-/g, '').slice(0, 16)}`;
  }

  function deepClone(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') {
      try {
        return structuredClone(value);
      } catch {
        /* fall through */
      }
    }
    return JSON.parse(JSON.stringify(value));
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(text) {
    return escapeHtml(text).replace(/`/g, '&#96;');
  }

  function slugify(value) {
    const text = String(value == null ? '' : value).trim().toLowerCase();
    const slug = text
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (slug) return slug;
    if (!text) return 'untitled';
    // Non-Latin names (for example Chinese) have no ASCII slug. Keep a
    // stable short hash so different names do not all collapse to "untitled".
    let hash = 0;
    for (const ch of text) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) >>> 0;
    return `id-${hash.toString(36)}`;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function numberOr(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function intOr(value, fallback) {
    const n = Math.trunc(Number(value));
    return Number.isFinite(n) ? n : fallback;
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function truncate(text, max) {
    const s = String(text == null ? '' : text);
    if (s.length <= max) return s;
    return `${s.slice(0, Math.max(0, max - 1))}…`;
  }

  function stripReasoningText(text) {
    let s = String(text == null ? '' : text);
    s = s.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
    const lastClose = s.toLowerCase().lastIndexOf('</think');
    if (lastClose >= 0) {
      const close = s.indexOf('>', lastClose);
      if (close >= 0) s = s.slice(close + 1).trim();
    }
    s = s.replace(/<\/?think(?:ing)?>/gi, '').trim();
    return s;
  }

  function signed(n) {
    const v = Number(n) || 0;
    return v >= 0 ? `+${v}` : `${v}`;
  }

  function abilityMod(score) {
    return Math.floor((numberOr(score, 10) - 10) / 2);
  }

  function proficiencyBonus(level) {
    return 2 + Math.floor((clamp(intOr(level, 1), 1, 20) - 1) / 4);
  }

  function formatClockTime(date) {
    const d = date ? new Date(date) : new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${formatClockTime(d)}`;
  }

  function normalizeMinute(value, fallback) {
    let n = intOr(value, intOr(fallback, 480));
    n = ((n % 1440) + 1440) % 1440;
    return n;
  }

  function formatClockMinutes(minute) {
    const m = normalizeMinute(minute, 0);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  function deriveTimeOfDay(minute) {
    const m = normalizeMinute(minute, 480);
    if (m < 300) return 'night';
    if (m < 420) return 'dawn';
    if (m < 720) return 'morning';
    if (m < 780) return 'midday';
    if (m < 1020) return 'afternoon';
    if (m < 1140) return 'dusk';
    if (m < 1320) return 'evening';
    return 'night';
  }

  function formatWorldClock(world) {
    const m = normalizeMinute(world?.minute, 480);
    const key = world?.timeOfDay || deriveTimeOfDay(m);
    const label = TIME_OF_DAY_LABELS[key] || TIME_OF_DAY_LABELS[deriveTimeOfDay(m)] || '';
    return `${formatClockMinutes(m)} ${label}`.trim();
  }

  function formatWorldDate(world) {
    return String(world?.inWorldDate || `第 ${Math.max(1, intOr(world?.day, 1))} 天`);
  }

  function worldClockText(world) {
    return `第 ${Math.max(1, intOr(world?.day, 1))} 天 ${formatWorldClock(world)}`;
  }

  function worldClockSnapshot(world) {
    const day = Math.max(1, intOr(world?.day, 1));
    const minute = normalizeMinute(world?.minute, 480);
    return {
      day,
      minute,
      timeOfDay: world?.timeOfDay || deriveTimeOfDay(minute),
      label: worldClockText({ ...world, day, minute })
    };
  }

  function clockToAbsolute(clock) {
    return (Math.max(1, intOr(clock?.day, 1)) - 1) * 1440 + normalizeMinute(clock?.minute, 0);
  }

  function absoluteToClock(abs) {
    const n = Math.max(0, intOr(abs, 0));
    return { day: Math.floor(n / 1440) + 1, minute: n % 1440 };
  }

  function diffWorldClock(from, to) {
    return clockToAbsolute(to) - clockToAbsolute(from);
  }

  function addWorldMinutes(clock, minutes) {
    return absoluteToClock(clockToAbsolute(clock) + intOr(minutes, 0));
  }

  function applyWorldClock(world, target) {
    if (!isPlainObject(world)) throw new Error('world state is missing');
    const from = worldClockSnapshot(world);
    const to = {
      day: Math.max(1, intOr(target?.day, from.day)),
      minute: normalizeMinute(target?.minute, from.minute)
    };
    if (diffWorldClock(from, to) < 0) throw new Error('world clock cannot move backwards');
    world.day = to.day;
    world.minute = to.minute;
    world.timeOfDay = deriveTimeOfDay(to.minute);
    if (/^第\s*\d+\s*天$/.test(String(world.inWorldDate || '').trim())) {
      world.inWorldDate = `第 ${to.day} 天`;
    }
    return worldClockSnapshot(world);
  }

  function safeParseJson(text, fallback) {
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  }

  function prettySkill(skill) {
    return String(skill).replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
  }

  function str(value, max) {
    const s = value == null ? '' : String(value).replace(/\u0000/g, '').trim();
    return max ? s.slice(0, max) : s;
  }

  function oneLine(value, max) {
    return str(value, max).replace(/\s+/g, ' ');
  }

  function parseHeaders(input, options) {
    if (!input) return {};
    const opts = options || {};
    const maxKeyLen = opts.maxKeyLen === undefined ? Infinity : opts.maxKeyLen;
    const maxValueLen = opts.maxValueLen === undefined ? Infinity : opts.maxValueLen;
    const blocked = new Set(opts.blocked || ['__proto__', 'constructor', 'prototype']);
    const out = {};
    const add = (key, value) => {
      const k = String(key == null ? '' : key).trim().slice(0, maxKeyLen);
      if (!k || blocked.has(k.toLowerCase())) return;
      if (typeof value !== 'string' || /[\r\n]/.test(value)) return;
      out[k] = String(value).trim().slice(0, maxValueLen);
    };
    if (typeof input === 'object') {
      for (const [k, v] of Object.entries(input)) add(k, v);
      return out;
    }
    const text = String(input).trim();
    if (!text) return {};
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) add(k, v);
      }
      return out;
    } catch {
      for (const line of text.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx > 0) add(line.slice(0, idx), line.slice(idx + 1));
      }
      return out;
    }
  }

  function sceneTransitionIntent(value) {
    const raw = oneLine(value, 400);
    if (!raw) return false;
    if (/[?？]|吗|是否|要不要|怎么走|在哪|哪里|多久|能不能|可不可以/.test(raw)) return false;
    if (/(?:不|别|先不|暂不|不要|不用|没打算|不准备)(?:去|前往|出发|动身|离开|进入|回到|返回|下去|上去|过去|上船|下船)/.test(raw)) return false;
    if (/\b(?:don't|do not|won't|will not|not going|no need to)\b/i.test(raw)) return false;
    if (/(?:去|前往|赶到|赶往|赶去|出发|动身|启程|回到|返回|进入|走进|走向|下去|上去|离开|撤离|撤退|上船|下船|抵达|来到|赶回)/.test(raw)) return true;
    return /\b(?:go|head|travel|move|walk|ride|sail|return|enter|leave|descend|climb|arrive|set out)\b(?:\s+\w+){0,3}\s+(?:to|into|back|down|up|toward|towards|for)\b/i.test(raw);
  }

  function isMetaQuestion(value, meta, options) {
    if (meta?.ooc) return true;
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return false;
    const explicit = [
      /\[ooc\]/i,
      /^\s*[\[【(（]\s*(?:ooc|meta|场外|出戏|非行动)/i,
      /(?:非行动|场外|出戏|不算行动|不是行动|meta\s*(?:问题|提问)?)/i,
      /(?:问问|问一下|问一句|想问|请问|问)\s*(?:一下|一句|个问题)?\s*(?:dm|DM)/,
      /(?:向|对|跟)\s*(?:dm|DM)\s*(?:提问|问)/,
      /^\s*(?:dm|DM)\s*[，,：:、]?\s*(?:在吗|现在(?:是什么|是|什么|队伍|我们|情况|状态|时间|几点)|目前(?:是什么|是|什么|情况|状态|队伍)|当前(?:是什么|是|什么|情况|状态)|情况|状态|时间|几点|是否|复盘|回顾|总结|确认|地图)/,
      /(?:现在|目前|当前)(?:是|有)?(?:什么|啥)(?:情况|状态)?/,
      /(?:什么情况|状态如何|状态怎么样|情况怎么样)/,
      /(?:描述一下|用地图|画个地图|给我画|地图描述|复盘|回顾|总结|梳理)/,
      /(?:现在|目前|当前)(?:是)?(?:什么时候|几点|哪一天|几号|第几天)/,
      /(?:几点|哪一天|几号|日期|时间线|过了多久|多久了)/,
      /(?:我们|队伍|大家)(?:现在)?(?:在哪|在哪儿|在哪里|都有谁|有谁)/,
      /(?:我们|队伍|大家)(?:现在)?(?:状态|情况)(?:怎么样|如何)/,
      /(?:队伍|大家)(?:现在)?(?:状态|情况|怎么样)/,
      /\bmeta\b/i
    ];
    if (explicit.some((cue) => cue.test(raw))) return true;
    if (options?.explicit) return false;
    const broad = [
      /(?:确认一下|核对一下|对一下|确认下)/,
      /(?:你|DM)(?:还)?记得/,
      /(?:我是不是|我有没有|我还剩)/
    ];
    return broad.some((cue) => cue.test(raw));
  }

  function metaBlockedTool(name, args) {
    const action = String(args?.action || 'list');
    if ([
      'roll_dice', 'get_state', 'set_state', 'log_event', 'tick', 'request_time_skip',
      'new_session', 'backup', 'set_scene', 'narrate', 'call_player', 'ask_party',
      'thread', 'contact'
    ].includes(name)) return name;
    const readOnly = {
      quest: ['list'],
      npc: ['list'],
      clock: ['list'],
      character: ['list', 'show'],
      book: ['list', 'status'],
      inventory: ['list'],
      memory: ['list'],
      plan: ['list']
    };
    if (readOnly[name] && !readOnly[name].includes(action)) return `${name} ${action}`;
    return '';
  }

  function uniqueStrings(list, maxItems, maxLen) {
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const value = oneLine(raw, maxLen);
      if (value && !out.includes(value)) out.push(value);
      if (out.length >= maxItems) break;
    }
    return out;
  }

  function normalizeQuestStatus(value) {
    return QUEST_STATUSES.includes(value) ? value : 'active';
  }

  function normalizeQuestCategory(value) {
    return QUEST_CATEGORIES.includes(value) ? value : '';
  }

  function inferQuestCategory(quest) {
    const explicit = normalizeQuestCategory(quest?.category);
    if (explicit) return explicit;
    // Legacy and compact quests: NPC commissions and offers are side quests;
    // everything else is treated as the scenario's mainline.
    if (quest?.giver || quest?.status === 'offered' || quest?.source === 'player') return 'side';
    return 'main';
  }

  function normalizeQuestStageStatus(value) {
    return QUEST_STAGE_STATUSES.includes(value) ? value : '';
  }

  function normalizeQuestTargets(value) {
    if (Array.isArray(value)) return uniqueStrings(value, 24, 80);
    if (typeof value === 'string') return uniqueStrings(value.split(/[,，、\n|]/), 24, 80);
    return [];
  }

  function dedupeQuestStages(stages) {
    const seen = new Set();
    return stages.filter((stage) => {
      if (seen.has(stage.text)) return false;
      seen.add(stage.text);
      return true;
    });
  }

  function expandQuestStages(stages, targets) {
    if (!targets.length || !stages.length) return stages;
    let usedPlaceholder = false;
    const expanded = [];
    for (const stage of stages) {
      if (!/\{target\}/i.test(stage.text)) {
        expanded.push({ ...stage });
        continue;
      }
      usedPlaceholder = true;
      targets.forEach((target, index) => {
        expanded.push({
          text: stage.text.replace(/\{target\}/gi, target),
          status: stage.status === 'active'
            ? (index === 0 ? 'active' : 'pending')
            : stage.status
        });
      });
    }
    if (usedPlaceholder) return expanded;
    const first = stages[0];
    if (!first) return stages;
    return [
      ...targets.map((target, index) => ({
        text: `${first.text}：${target}`,
        status: first.status === 'active'
          ? (index === 0 ? 'active' : 'pending')
          : first.status
      })),
      ...stages.slice(1).map((stage) => ({ ...stage }))
    ];
  }

  function normalizeQuestStages(raw, objective, status, targets, parallel) {
    const out = [];
    const add = (value) => {
      if (isPlainObject(value)) {
        const text = oneLine(value.text || value.title || value.objective, 300);
        if (!text) return;
        out.push({ text, status: normalizeQuestStageStatus(value.status) || 'pending' });
        return;
      }
      const text = oneLine(value, 300);
      if (!text) return;
      out.push({ text, status: 'pending' });
    };
    if (Array.isArray(raw)) raw.forEach(add);
    else if (typeof raw === 'string') raw.split(/\r?\n|;|\|/).forEach(add);
    let stages = dedupeQuestStages(out);
    const targetList = normalizeQuestTargets(targets);
    if (!stages.length && targetList.length) {
      const base = oneLine(objective, 300);
      stages = targetList.map((target) => ({
        text: base ? `${base}：${target}` : target,
        status: 'pending'
      }));
    } else if (!stages.length) {
      const text = oneLine(objective, 300);
      if (text) stages.push({ text, status: 'pending' });
    }
    if (targetList.length) stages = dedupeQuestStages(expandQuestStages(stages, targetList));
    const finalStatus = normalizeQuestStatus(status);
    if (finalStatus === 'completed') {
      for (const stage of stages) stage.status = 'done';
    } else if (finalStatus === 'failed') {
      for (const stage of stages) {
        if (stage.status !== 'done') stage.status = 'failed';
      }
    } else if (finalStatus === 'offered' || finalStatus === 'abandoned' || finalStatus === 'declined') {
      for (const stage of stages) {
        if (stage.status === 'active') stage.status = 'pending';
      }
    } else if (finalStatus === 'active') {
      if (parallel) {
        for (const stage of stages) {
          if (stage.status === 'pending') stage.status = 'active';
        }
      } else {
        const activeStages = stages.filter((stage) => stage.status === 'active');
        for (const extra of activeStages.slice(1)) extra.status = 'pending';
        if (!activeStages.length) {
          const next = stages.find((stage) => stage.status === 'pending');
          if (next) next.status = 'active';
        }
      }
    }
    return stages;
  }

  function defaultQuestKnownTo(campaign, threadId) {
    if (!threadId) return uniqueStrings(campaign?.party, 80, 80);
    const thread = (campaign?.threads || []).find((entry) => entry.id === threadId);
    if (thread) {
      const present = uniqueStrings(thread.present, 80, 80);
      if (present.length) return present;
      return thread.kind === 'main' ? uniqueStrings(campaign?.party, 80, 80) : [];
    }
    return [];
  }

  function normalizeQuestRecord(quest, index, campaign) {
    const q = isPlainObject(quest) ? quest : {};
    q.id = oneLine(q.id, 80) || slugify(q.title || `quest-${index + 1}`);
    q.rootId = oneLine(q.rootId, 80) || q.id;
    q.title = oneLine(q.title, 240) || '未命名任务';
    q.status = normalizeQuestStatus(q.status);
    q.objective = truncate(String(q.objective || '').trim(), 2000);
    q.giver = oneLine(q.giver, 160);
    q.reward = oneLine(q.reward, 500);
    q.category = inferQuestCategory(q);
    q.notes = truncate(String(q.notes || ''), 4000);
    q.threadId = oneLine(q.threadId, 80);
    const rawKnownTo = q.knownTo !== undefined ? q.knownTo : q.known_to;
    const hadKnownTo = Array.isArray(rawKnownTo);
    q.knownTo = uniqueStrings(Array.isArray(rawKnownTo) ? rawKnownTo : (rawKnownTo ? [rawKnownTo] : []), 80, 80);
    if (!hadKnownTo) q.knownTo = defaultQuestKnownTo(campaign, q.threadId);
    q.parallel = !!q.parallel;
    q.stages = normalizeQuestStages(q.stages, q.objective, q.status, null, q.parallel);
    if (q.status === 'active' && q.stages.length
      && !q.stages.some((stage) => stage.status === 'active' || stage.status === 'pending')) {
      q.status = q.stages.some((stage) => stage.status === 'failed') ? 'failed' : 'completed';
    }
    q.source = q.source === 'player' ? 'player' : 'dm';
    q.createdAt = oneLine(q.createdAt, 40) || nowIso();
    q.updatedAt = oneLine(q.updatedAt, 40) || q.createdAt;
    q.offeredAt = oneLine(q.offeredAt, 40) || (q.status === 'offered' ? q.createdAt : null);
    q.respondedAt = oneLine(q.respondedAt, 40) || null;
    q.respondedBy = oneLine(q.respondedBy, 80);
    q.forkedAt = oneLine(q.forkedAt, 40) || null;
    q.forkedFrom = oneLine(q.forkedFrom, 80);
    q.pendingMerge = !!q.pendingMerge;
    q.mergeTargetId = oneLine(q.mergeTargetId, 80);
    q.mergedFrom = uniqueStrings(q.mergedFrom, 24, 160);
    q.mergeConflicts = (Array.isArray(q.mergeConflicts) ? q.mergeConflicts : [])
      .slice(0, 20)
      .map((conflict) => {
        const stage = oneLine(conflict?.stage, 300);
        return {
          stage,
          kind: ['stage', 'status', 'next', 'category'].includes(conflict?.kind)
            ? conflict.kind
            : (stage === '任务状态' ? 'status' : stage === '任务分类' ? 'category' : stage === '后续子目标' ? 'next' : 'stage'),
          left: oneLine(conflict?.left, 40),
          right: oneLine(conflict?.right, 40),
          from: oneLine(conflict?.from, 80)
        };
      })
      .filter((conflict) => conflict.stage);
    q.resolvedAt = ['active', 'offered'].includes(q.status)
      ? null
      : (oneLine(q.resolvedAt, 40) || q.updatedAt);
    delete q.known_to;
    return q;
  }

  function questProgress(quest) {
    const stages = Array.isArray(quest?.stages) ? quest.stages : [];
    const total = stages.length;
    const done = stages.filter((stage) => stage.status === 'done').length;
    const failed = stages.filter((stage) => stage.status === 'failed').length;
    const current = stages.find((stage) => stage.status === 'active')
      || stages.find((stage) => stage.status === 'pending')
      || null;
    if (!total) {
      const complete = quest?.status === 'completed';
      const archived = ['completed', 'failed', 'abandoned'].includes(quest?.status);
      return {
        done: 0,
        failed: 0,
        total: 0,
        percent: archived ? 100 : 0,
        current: '',
        activeIndex: -1,
        complete
      };
    }
    return {
      done,
      failed,
      total,
      percent: Math.round(((done + failed) / total) * 100),
      current: current?.text || '',
      activeIndex: current ? stages.indexOf(current) : -1,
      complete: done === total
    };
  }

  function characterIdsFrom(game, values) {
    const raw = Array.isArray(values)
      ? values
      : (values == null ? [] : String(values).split(','));
    const out = [];
    for (const value of raw) {
      const key = String(value || '').trim().toLowerCase();
      if (!key) continue;
      const id = Object.keys(game.characters || {}).find((candidate) => {
        const ch = game.characters[candidate];
        return candidate.toLowerCase() === key || String(ch?.name || '').toLowerCase() === key;
      });
      if (id && !out.includes(id)) out.push(id);
    }
    return out;
  }

  function playerQuestLog(game, viewerId, threadId) {
    const thread = threadId ? threadById(game, threadId) : activeThread(game);
    const viewer = oneLine(viewerId, 80) || activeHumans(game)[0] || '';
    const known = (quest) => {
      if (!quest.threadId) return true;
      const knownTo = Array.isArray(quest.knownTo) ? quest.knownTo : [];
      if (!knownTo.length) return false;
      return !!viewer && knownTo.includes(viewer);
    };
    const visible = (game.state.quests || []).filter(known);
    const byUpdated = (a, b) => (Date.parse(b.updatedAt || b.createdAt || '') || 0)
      - (Date.parse(a.updatedAt || a.createdAt || '') || 0);
    const byResolved = (a, b) => (Date.parse(b.resolvedAt || b.updatedAt || '') || 0)
      - (Date.parse(a.resolvedAt || a.updatedAt || '') || 0);
    const active = visible.filter((quest) => quest.status === 'active').sort(byUpdated);
    const offered = visible
      .filter((quest) => quest.status === 'offered'
        && (!quest.threadId || !thread || quest.threadId === thread.id))
      .sort(byUpdated);
    const archived = visible
      .filter((quest) => ['completed', 'failed', 'abandoned', 'declined'].includes(quest.status))
      .sort(byResolved);
    return { active, offered, archived, viewer };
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
  function createLibraryStore(options) {
    const opts = options || {};
    const dbName = opts.dbName;
    const dbVersion = opts.dbVersion || 1;
    const storeName = opts.storeName || 'items';
    const lsKey = opts.lsKey;
    const lsFormat = opts.lsFormat || 'dnd-open-library';
    const lsField = opts.lsField || 'items';
    const lsVersion = opts.version || 1;
    const label = opts.label || '资料库';
    let dbPromise = null;
    let fallback = false;
    let warning = '';

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (!global.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = global.indexedDB.open(dbName, dbVersion);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      });
      return dbPromise;
    }

    function readLocal() {
      try {
        const raw = global.localStorage?.getItem(lsKey);
        const data = raw ? JSON.parse(raw) : null;
        return Array.isArray(data) ? data : (Array.isArray(data?.[lsField]) ? data[lsField] : []);
      } catch {
        return [];
      }
    }

    function writeLocal(list) {
      global.localStorage?.setItem(lsKey, JSON.stringify({
        format: lsFormat,
        version: lsVersion,
        [lsField]: list
      }));
    }

    async function readAll() {
      if (!fallback) {
        try {
          const db = await openDb();
          const rows = await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => reject(req.error);
          });
          return rows;
        } catch {
          fallback = true;
          warning = `IndexedDB 不可用，${label}已退回 localStorage。`;
        }
      }
      return readLocal();
    }

    async function writeAll(list) {
      if (!fallback) {
        try {
          const db = await openDb();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            store.clear();
            for (const item of list) store.put(item);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => reject(tx.error);
          });
          return true;
        } catch {
          fallback = true;
          warning = `IndexedDB 写入失败，${label}已退回 localStorage。`;
        }
      }
      writeLocal(list);
      return true;
    }

    return {
      readAll,
      writeAll,
      readLocal,
      writeLocal,
      isFallback: () => fallback,
      warning: () => warning
    };
  }
