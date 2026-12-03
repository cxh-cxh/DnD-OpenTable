import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';

const { DnD } = loadCore();

test('time of day: clock labels come from the minute', () => {
  assert.equal(DnD.deriveTimeOfDay(899), 'afternoon');
  assert.equal(DnD.deriveTimeOfDay(1020), 'dusk');
  assert.equal(DnD.deriveTimeOfDay(1320), 'night');
});
