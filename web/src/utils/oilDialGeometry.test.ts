import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  OIL_ARC_END_DEG,
  OIL_ARC_START_DEG,
  OIL_DIAL_CX,
  OIL_DIAL_CY,
  buildOilDialSegments,
  buildOilDialTicks,
  classifyOilScaleZone,
  computeOilNeedleGeometry,
} from './oilDialGeometry';

test('classifyOilScaleZone flags warning in last 50h and critical in last 25h across all limits', () => {
  assert.equal(classifyOilScaleZone(150, 250), 'normal');
  assert.equal(classifyOilScaleZone(200, 250), 'warning');
  assert.equal(classifyOilScaleZone(225, 250), 'critical');

  assert.equal(classifyOilScaleZone(149, 200), 'normal');
  assert.equal(classifyOilScaleZone(150, 200), 'warning');
  assert.equal(classifyOilScaleZone(175, 200), 'critical');

  assert.equal(classifyOilScaleZone(249, 300), 'normal');
  assert.equal(classifyOilScaleZone(250, 300), 'warning');
  assert.equal(classifyOilScaleZone(275, 300), 'critical');
});

test('buildOilDialSegments spans 180..360 deg with accurate fractional fill and luminous head falloff', () => {
  const segs = buildOilDialSegments(250, 0.5, true, 30, 1.05);
  assert.equal(segs.length, 30);
  assert.equal(segs[0].startDeg, OIL_ARC_START_DEG);
  assert.ok(Math.abs(segs[29].endDeg - OIL_ARC_END_DEG) < 0.001);

  // First 15 segments are fully lit at ratio 0.5, remaining 15 are unlit
  assert.equal(segs[14].fill, 1);
  assert.equal(segs[15].fill, 0);

  // Head fade is brightest right behind the needle (index 14) compared to start (index 0)
  assert.ok(segs[14].headFade > segs[0].headFade);
  assert.equal(segs[15].headFade, 0);

  // Final segments are classified as critical redline zone
  assert.equal(segs[29].zone, 'critical');
});

test('buildOilDialTicks produces 5h micro, 10h minor, and 50h major ticks with calibrated labels', () => {
  const ticks250 = buildOilDialTicks(250);
  assert.equal(ticks250.length, 51);
  const majors = ticks250.filter((t) => t.kind === 'major');
  assert.deepEqual(
    majors.map((t) => t.label),
    ['0', '50', '100', '150', '200', '250'],
  );

  const ticks300 = buildOilDialTicks(300);
  assert.equal(ticks300.length, 61);
  assert.equal(ticks300[ticks300.length - 1].label, '300');
  assert.equal(ticks300[ticks300.length - 1].deg, 360);
});

test('buildOilDialTicks ends exactly at arbitrary custom limits without overflow', () => {
  const ticks333 = buildOilDialTicks(333);
  const last = ticks333[ticks333.length - 1];
  assert.equal(last.hours, 333);
  assert.equal(last.deg, 360);
  assert.equal(last.kind, 'major');
  assert.equal(last.label, '333');
  assert.ok(ticks333.every((t) => t.hours <= 333));
  assert.equal(ticks333[ticks333.length - 2].hours, 325);

  // Major label within 25h of a non-multiple limit is suppressed
  const ticks310 = buildOilDialTicks(310);
  const major300 = ticks310.find((t) => t.hours === 300);
  assert.ok(major300);
  assert.equal(major300.label, undefined);
  assert.equal(ticks310[ticks310.length - 1].label, '310');
});

test('computeOilNeedleGeometry creates valid 3D faceted blade and hover shadow without NaN', () => {
  const geom = computeOilNeedleGeometry(OIL_DIAL_CX, OIL_DIAL_CY, 270);
  // At 270 deg (12 o'clock), tip x equals CX and tip y is above CY
  assert.ok(Math.abs(geom.tip.x - OIL_DIAL_CX) < 0.01);
  assert.ok(geom.tip.y < OIL_DIAL_CY);
  assert.ok(!geom.litFacetPoints.includes('NaN'));
  assert.ok(!geom.shadeFacetPoints.includes('NaN'));
  assert.ok(!geom.shadowBladePoints.includes('NaN'));
  assert.ok(geom.bezelBounceStartDeg < 270 && geom.bezelBounceEndDeg > 270);
});
