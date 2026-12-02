import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';

const { DnD } = loadCore();

function journey(overrides = {}) {
  return DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    status: 'traveling',
    ...overrides
  }, { day: 1, minute: 480 });
}

test('journey: normalize derives reference total and encounter guidance', () => {
  const j = journey({
    remainingMinutes: 540,
    travelElapsedMinutes: 60,
    legMinutes: 90,
    checkinMinutes: 360,
    nextCheckpointAt: { day: 1, minute: 600 },
    checkpoint: { reasons: ['checkin'] },
    autoContinue: true,
    campAtNight: false
  });
  assert.equal(j.totalMinutes, 600);
  assert.equal(j.encounterIntervalMinutes, 90);
  assert.equal(j.lastTravelMinutes, 0);
});

test('journey: progress helper reports reference minutes, not clock', () => {
  const j = journey({ totalMinutes: 600, remainingMinutes: 300, travelElapsedMinutes: 300 });
  const p = DnD.journeyProgress(j);
  assert.equal(p.percent, 50);
  assert.equal(p.total, 600);
  assert.equal(p.elapsed, 300);
  assert.equal(p.remaining, 300);
  assert.equal(p.label, 'Orlane → Hookhill');
});

test('journey: normalize bounds corrupt totals and elapsed', () => {
  const j = journey({ totalMinutes: 999999, remainingMinutes: 999999, travelElapsedMinutes: 0 });
  assert.equal(j.totalMinutes, 43200);
  assert.equal(j.remainingMinutes, 43200);
  const overElapsed = journey({ totalMinutes: 600, remainingMinutes: 300, travelElapsedMinutes: 9999 });
  assert.equal(overElapsed.travelElapsedMinutes, 600);
  assert.equal(DnD.journeyProgress(overElapsed).percent, 100);
});

test('journey: progress clamps odd or legacy totals', () => {
  const j = journey({ totalMinutes: 0, remainingMinutes: 0, travelElapsedMinutes: 0 });
  const p = DnD.journeyProgress(j);
  assert.equal(p.percent, 0);
  assert.equal(p.total, 0);
});

test('journey: turn hint separates travel montage from paused journey', () => {
  const traveling = DnD.travelTurnHint(journey());
  assert.match(traveling, /60/);
  assert.match(traveling, /遭遇/);
  assert.match(traveling, /事件/);
  const paused = DnD.travelTurnHint(journey({ status: 'paused', pauseReason: 'manual' }));
  assert.match(paused, /resume/i);
});
