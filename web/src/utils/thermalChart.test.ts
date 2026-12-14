import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getThermalScaleSpec } from './telemetry';
import {
  TREND_SAMPLE_COUNT,
  advanceThermalHistory,
  buildMonotoneSplinePath,
  buildRealisticThermalHistory,
  computeMovingAverage,
} from './thermalChart';

test('buildRealisticThermalHistory stays strictly within scale bounds and ends at exact current temp', () => {
  const coolantSpec = getThermalScaleSpec('coolant', 103);
  const atfSpec = getThermalScaleSpec('atf', 96);
  const oilSpec = getThermalScaleSpec('oil', 112);

  for (const temp of [35, 59, 90, 104, 109]) {
    const series = buildRealisticThermalHistory('coolant', temp, coolantSpec);
    assert.equal(series.length, TREND_SAMPLE_COUNT);
    assert.equal(series[series.length - 1], temp);
    for (const v of series) {
      assert.ok(v >= coolantSpec.minC && v <= coolantSpec.maxC, `coolant ${v} out of bounds`);
    }
    // Realistic thermal trajectory has meaningful rise/modulation rather than a flat line
    const spread = Math.max(...series) - Math.min(...series);
    assert.ok(spread >= 4, `expected realistic spread >= 4°C, got ${spread}`);
  }

  const atfSeries = buildRealisticThermalHistory('atf', 53, atfSpec);
  assert.equal(atfSeries[atfSeries.length - 1], 53);
  assert.ok(atfSeries.every((v) => v >= atfSpec.minC && v <= atfSpec.maxC));

  const oilSeries = buildRealisticThermalHistory('oil', 84.8, oilSpec);
  assert.equal(oilSeries[oilSeries.length - 1], 84.8);
  assert.ok(oilSeries.every((v) => v >= oilSpec.minC && v <= oilSpec.maxC));
});

test('coolant and ATF generate distinct thermodynamic profiles rather than cloned curves', () => {
  const spec = getThermalScaleSpec('coolant', 103);
  const coolant = buildRealisticThermalHistory('coolant', 75, spec);
  const atf = buildRealisticThermalHistory('atf', 75, spec);

  let diffSum = 0;
  for (let i = 0; i < coolant.length; i++) {
    diffSum += Math.abs(coolant[i] - atf[i]);
  }
  assert.ok(diffSum > 20, `expected coolant and ATF curves to differ clearly, diffSum=${diffSum}`);
});

test('advanceThermalHistory appends small live ticks and re-seeds cleanly on large scenario jumps', () => {
  const spec = getThermalScaleSpec('coolant', 103);
  const initial = buildRealisticThermalHistory('coolant', 59, spec);

  // Small drift appends one point and preserves earlier history
  const drifted = advanceThermalHistory(initial, 60.2, spec, 'coolant');
  assert.equal(drifted.length, initial.length);
  assert.equal(drifted[drifted.length - 1], 60.2);
  assert.equal(drifted[0], initial[1]);

  // Large jump (e.g. switching to Stress scenario 109°C) re-seeds a smooth climb without a vertical cliff
  const jumped = advanceThermalHistory(initial, 109, spec, 'coolant');
  assert.equal(jumped.length, initial.length);
  assert.equal(jumped[jumped.length - 1], 109);
  const maxStep = Math.max(
    ...jumped.slice(1).map((v, i) => Math.abs(v - jumped[i])),
  );
  assert.ok(maxStep < 8, `expected smooth re-seeded trajectory without cliff, maxStep=${maxStep}`);
});

test('computeMovingAverage smooths variance and preserves final reading', () => {
  const raw = [40, 44, 41, 47, 45, 50, 52, 55];
  const avg = computeMovingAverage(raw, 2);
  assert.equal(avg.length, raw.length);
  assert.equal(avg[avg.length - 1], 55);
  assert.ok(avg.every((v) => Number.isFinite(v)));
});

test('buildMonotoneSplinePath creates valid cubic SVG paths without NaN', () => {
  const pts = [
    { x: 0, y: 120 },
    { x: 40, y: 105 },
    { x: 80, y: 112 },
    { x: 120, y: 80 },
    { x: 160, y: 74 },
  ];
  const path = buildMonotoneSplinePath(pts);
  assert.ok(path.startsWith('M 0.00 120.00'));
  assert.ok(path.includes(' C '));
  assert.ok(!path.includes('NaN'));
  assert.equal((path.match(/ C /g) ?? []).length, pts.length - 1);
});

test('buildRealisticThermalHistory and advanceThermalHistory handle sub-zero winter temperatures cleanly', () => {
  const winterSpec = getThermalScaleSpec('coolant', 103, -22);
  assert.equal(winterSpec.minC, -30);

  const series = buildRealisticThermalHistory('coolant', -22, winterSpec);
  assert.equal(series.length, TREND_SAMPLE_COUNT);
  assert.equal(series[series.length - 1], -22);
  assert.ok(series.every((v) => v >= winterSpec.minC && v <= winterSpec.maxC));

  const next = advanceThermalHistory(series, -20.5, winterSpec, 'coolant');
  assert.equal(next[next.length - 1], -20.5);
});
