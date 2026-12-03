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

  function timeOfDayLightText(world) {
    const minute = normalizeMinute(world?.minute, 480);
    const key = world?.timeOfDay || deriveTimeOfDay(minute);
    switch (key) {
      case 'dawn': return '黎明，天刚亮';
      case 'morning': return '上午，天光大亮';
      case 'midday': return '正午，日光最强';
      case 'afternoon': return `下午，天还亮着（黄昏约 ${formatClockMinutes(1020)} 后）`;
      case 'dusk': return '黄昏，日落前后';
      case 'evening': return '傍晚，天色已暗';
      case 'night': return '夜晚，天黑';
      default: return '';
    }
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
