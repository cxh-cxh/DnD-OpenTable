import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';

const { DnD } = loadCore();

test('time of day: afternoon is daylight and dusk starts at 17:00', () => {
  assert.equal(DnD.deriveTimeOfDay(899), 'afternoon');
  assert.equal(DnD.timeOfDayLightText({ day: 1, minute: 899 }), '下午，天还亮着（黄昏约 17:00 后）');
  assert.match(DnD.timeOfDayLightText({ day: 1, minute: 1020 }), /黄昏/);
  assert.match(DnD.timeOfDayLightText({ day: 1, minute: 1320 }), /天黑/);
});
