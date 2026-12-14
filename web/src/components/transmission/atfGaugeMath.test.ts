import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  ATF_MAJOR_LABELS,
  buildAtfVernierTicks,
  computeAtfHorizontalZones,
  getAtfZoneDescriptor,
  tempToAtfScalePct,
} from './atfGaugeMath';

test('tempToAtfScalePct clamps to 0..150 °C range', () => {
  assert.equal(tempToAtfScalePct(-20), 0);
  assert.equal(tempToAtfScalePct(0), 0);
  assert.equal(tempToAtfScalePct(75), 50);
  assert.equal(tempToAtfScalePct(150), 100);
  assert.equal(tempToAtfScalePct(195), 100);
});

test('computeAtfHorizontalZones aligns cold, optimum, warning, and critical bands', () => {
  const zones = computeAtfHorizontalZones(96);

  assert.equal(zones.cold.leftPct, 0);
  assert.equal(zones.cold.widthPct, 30); // 45 / 150

  assert.ok(Math.abs(zones.optimum.leftPct - (70 / 150) * 100) < 0.001);
  assert.ok(Math.abs(zones.optimum.widthPct - (25 / 150) * 100) < 0.001);

  assert.ok(Math.abs(zones.warning.leftPct - (96 / 150) * 100) < 0.001);
  assert.ok(Math.abs(zones.warning.widthPct - (9 / 150) * 100) < 0.001);

  assert.ok(Math.abs(zones.critical.leftPct - (105 / 150) * 100) < 0.001);
  assert.ok(Math.abs(zones.critical.widthPct - (45 / 150) * 100) < 0.001);
});

test('buildAtfVernierTicks emits 14 interior ticks with major marks at 50°C and 100°C', () => {
  const ticks = buildAtfVernierTicks(96);
  assert.equal(ticks.length, 14);
  assert.equal(ticks[0].tempC, 10);
  assert.equal(ticks[0].zone, 'cold');
  assert.equal(ticks[ticks.length - 1].tempC, 140);
  assert.equal(ticks[ticks.length - 1].zone, 'critical');

  const majors = ticks.filter((t) => t.isMajor).map((t) => t.tempC);
  assert.deepEqual(majors, [50, 100]);

  const tick80 = ticks.find((t) => t.tempC === 80);
  assert.equal(tick80?.zone, 'optimum');

  const tick100 = ticks.find((t) => t.tempC === 100);
  assert.equal(tick100?.zone, 'warning');
});

test('ATF_MAJOR_LABELS span 0..150 °C at exact proportional anchors', () => {
  assert.deepEqual(
    ATF_MAJOR_LABELS.map((l) => l.tempC),
    [0, 50, 100, 150],
  );
  assert.equal(ATF_MAJOR_LABELS[0].posPct, 0);
  assert.equal(ATF_MAJOR_LABELS[3].posPct, 100);
});

test('getAtfZoneDescriptor classifies cold, warmup, optimum, above-optimum, and critical states', () => {
  assert.equal(getAtfZoneDescriptor(35, 'cold'), 'Холодное масло');
  assert.equal(getAtfZoneDescriptor(58, 'normal'), 'Прогрев к оптимуму');
  assert.equal(getAtfZoneDescriptor(70, 'normal'), 'Рабочий коридор');
  assert.equal(getAtfZoneDescriptor(84, 'normal'), 'Рабочий коридор');
  assert.equal(getAtfZoneDescriptor(95, 'normal'), 'Рабочий коридор');
  assert.equal(getAtfZoneDescriptor(98, 'normal'), 'Выше оптимума');
  assert.equal(getAtfZoneDescriptor(98, 'warning'), 'Выше оптимума');
  assert.equal(getAtfZoneDescriptor(106, 'critical'), 'Критический нагрев');
});
