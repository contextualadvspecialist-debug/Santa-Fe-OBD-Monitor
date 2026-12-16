import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  appendTelemetryHistory,
  buildCornerScaleSegments,
  buildGearArcSegments,
  buildSparklineGeometry,
  clampSpecularLight,
  computeCockpitOpticalState,
  computeFullscreenMetrics,
  createInitialHistory,
  describeSvgArc,
  formatGearDisplay,
  formatRpmDisplay,
  getGearSegmentState,
  getLoadTone,
  getVoltageBarPercent,
  polarToCartesian,
} from './fullscreenDash';
import {
  DEFAULT_ENGINE_HOURS,
  DEFAULT_SETTINGS,
  EMPTY_ECU_TELEMETRY,
} from './telemetry';

test('formatGearDisplay formats Drive gears as pure numbers without D prefix and P/R/N selectors cleanly', () => {
  assert.deepEqual(formatGearDisplay('D', 5), {
    primary: '5',
    selector: 'D',
    gearStep: 5,
    isDriveGear: true,
  });
  assert.deepEqual(formatGearDisplay('D', 0), {
    primary: 'D',
    selector: 'D',
    gearStep: 0,
    isDriveGear: true,
  });
  assert.deepEqual(formatGearDisplay('P', 0), {
    primary: 'P',
    selector: 'P',
    gearStep: 0,
    isDriveGear: false,
  });
  assert.deepEqual(formatGearDisplay('R', 0), {
    primary: 'R',
    selector: 'R',
    gearStep: 0,
    isDriveGear: false,
  });
});

test('buildGearArcSegments and getGearSegmentState compute 6-speed dial geometry and states', () => {
  const segs = buildGearArcSegments(680, 206, 68, 54, 75, 80);
  assert.equal(segs.length, 6);
  assert.equal(segs[0].step, 1);
  assert.equal(segs[5].step, 6);
  for (const seg of segs) {
    assert.ok(seg.arcPath.startsWith('M '));
    assert.ok(seg.arcPath.includes('A 68 68'));
    assert.ok(seg.endDeg > seg.startDeg);
  }

  assert.deepEqual(getGearSegmentState(5, 'D', 5), { state: 'active', intensity: 1 });
  assert.equal(getGearSegmentState(3, 'D', 5).state, 'passed');
  assert.equal(getGearSegmentState(6, 'D', 5).state, 'idle');
  assert.equal(getGearSegmentState(2, 'R', 0).state, 'reverse');
  assert.equal(getGearSegmentState(1, 'P', 0).state, 'idle');
  assert.equal(getGearSegmentState(1, 'D', 0).state, 'idle');
});

test('buildCornerScaleSegments classifies thermal and voltage zones and tracks active tip accurately', () => {
  const coolantSegs = buildCornerScaleSegments(50, 20, {
    coldEndPct: 45,
    warnStartPct: 80,
    critStartPct: 90,
  });
  assert.equal(coolantSegs.length, 20);
  assert.equal(coolantSegs.filter((s) => s.lit).length, 10);
  assert.equal(coolantSegs[9].isTip, true);
  assert.equal(coolantSegs[0].zone, 'cold');
  assert.equal(coolantSegs[10].zone, 'normal');
  assert.equal(coolantSegs[16].zone, 'warning');
  assert.equal(coolantSegs[19].zone, 'critical');

  const voltageSegs = buildCornerScaleSegments(76, 20, {
    lowCritEndPct: 24,
    lowWarnEndPct: 36,
    critStartPct: 92,
  });
  assert.equal(voltageSegs[0].zone, 'critical');
  assert.equal(voltageSegs[5].zone, 'warning');
  assert.equal(voltageSegs[14].zone, 'normal');
  assert.equal(voltageSegs[19].zone, 'critical');
});

test('formatRpmDisplay inserts thin space separator for thousands', () => {
  assert.equal(formatRpmDisplay(820), '820');
  assert.equal(formatRpmDisplay(2850), '2\u2009850');
  assert.equal(formatRpmDisplay(6005), '6\u2009005');
});

test('getLoadTone and getVoltageBarPercent clamp boundaries accurately', () => {
  assert.equal(getLoadTone(42), 'normal');
  assert.equal(getLoadTone(78), 'warning');
  assert.equal(getLoadTone(91), 'critical');

  assert.equal(getVoltageBarPercent(10.0), 0);
  assert.equal(getVoltageBarPercent(13.0), 50);
  assert.equal(getVoltageBarPercent(16.0), 100);
});

test('computeFullscreenMetrics derives all 8 metrics, standby state, and alert states', () => {
  const standby = computeFullscreenMetrics(
    EMPTY_ECU_TELEMETRY,
    DEFAULT_ENGINE_HOURS,
    DEFAULT_SETTINGS,
  );
  assert.equal(standby.speedKmh, 0);
  assert.equal(standby.rpm, 0);
  assert.equal(standby.gear.primary, 'P');
  assert.equal(standby.voltageFormatted, '—');
  assert.equal(standby.voltageStatus.level, 'normal');

  const highway = computeFullscreenMetrics(
    {
      ...EMPTY_ECU_TELEMETRY,
      speedKmh: 110,
      rpm: 2915,
      gear: 5,
      selector: 'D',
      coolantTempC: 90,
      atfTempC: 73,
      ecuVoltage: 14.28,
    },
    { ...DEFAULT_ENGINE_HOURS, currentHours: 142.5, limitHours: 250 },
    DEFAULT_SETTINGS,
  );
  assert.equal(highway.speedKmh, 110);
  assert.equal(highway.gear.primary, '5');
  assert.equal(highway.engineHoursFormatted, '142.5');
  assert.equal(highway.engineHoursLimit, 250);
  assert.equal(highway.engineHoursPct, 57);
  assert.equal(highway.isRedline, false);

  const stress = computeFullscreenMetrics(
    {
      ...EMPTY_ECU_TELEMETRY,
      speedKmh: 42,
      rpm: 6180,
      gear: 2,
      selector: 'D',
      coolantTempC: 109,
      atfTempC: 106,
      engineLoadPct: 91,
      ecuVoltage: 12.14,
    },
    DEFAULT_ENGINE_HOURS,
    DEFAULT_SETTINGS,
  );
  assert.equal(stress.coolantStatus.level, 'critical');
  assert.equal(stress.atfStatus.level, 'critical');
  assert.equal(stress.voltageStatus.level, 'critical');
  assert.equal(stress.loadTone, 'critical');
});

test('polarToCartesian and describeSvgArc compute valid SVG geometry', () => {
  const right = polarToCartesian(100, 100, 50, 0);
  assert.deepEqual(right, { x: 150, y: 100 });

  const bottom = polarToCartesian(100, 100, 50, 90);
  assert.deepEqual(bottom, { x: 100, y: 150 });

  const arc = describeSvgArc(100, 100, 50, 135, 405);
  assert.ok(arc.startsWith('M '));
  assert.ok(arc.includes('A 50 50 0 1 1'));
});

test('telemetry history rolling buffer and sparkline path stay bounded', () => {
  let history = createInitialHistory(
    { coolantTempC: 90, atfTempC: 73, ecuVoltage: 14.28 },
    12,
  );
  assert.equal(history.coolant.length, 12);
  history = appendTelemetryHistory(
    history,
    { coolantTempC: 95, atfTempC: 80, ecuVoltage: 14.1 },
    12,
  );
  assert.equal(history.coolant.length, 12);
  assert.equal(history.coolant[11], 95);

  const geom = buildSparklineGeometry(history.coolant, 180, 48, 30, 120);
  assert.ok(geom.linePath.startsWith('M 0 '));
  assert.ok(geom.areaPath.endsWith('Z'));
  assert.equal(geom.lastPoint.x, 180);
});

test('computeCockpitOpticalState scales photon flow, redline intensity, and reflections smoothly', () => {
  const cruise = computeCockpitOpticalState(0.45, 0.35, 32, false, true, true);
  assert.equal(cruise.redlineIntensity, 0);
  assert.ok(cruise.speedFlowDurationSec > 2.5 && cruise.speedFlowDurationSec < 4.0);
  assert.ok(cruise.deckReflectionOpacity > 0.25 && cruise.deckReflectionOpacity <= 0.65);
  assert.ok(cruise.gearOrbitOpacity > 0.3);

  const redline = computeCockpitOpticalState(0.92, 0.96, 95, true, true, true);
  assert.equal(redline.redlineIntensity, 1);
  assert.ok(redline.rpmFlowDurationSec < cruise.rpmFlowDurationSec);
  assert.ok(redline.speedFlowDurationSec < cruise.speedFlowDurationSec);

  const parkedLight = computeCockpitOpticalState(0, 0.1, 10, false, false, false);
  assert.equal(parkedLight.redlineIntensity, 0);
  assert.equal(parkedLight.gearOrbitOpacity, 0.08);
});

test('clampSpecularLight bounds normalized coordinates within safe glare range', () => {
  assert.deepEqual(clampSpecularLight(0, 0), { lightX: 50, lightY: 22 });
  assert.deepEqual(clampSpecularLight(5, -5), { lightX: 74, lightY: 4 });
  assert.deepEqual(clampSpecularLight(-2, 2), { lightX: 26, lightY: 40 });
});

