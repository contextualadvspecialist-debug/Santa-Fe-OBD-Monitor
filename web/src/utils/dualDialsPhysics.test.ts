import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  DIAL_ANGLE_STEP_DEG,
  DIAL_FRAME_INTERVAL_MS,
  DUAL_DIAL_START_DEG,
  DUAL_DIAL_SWEEP_DEG,
  RPM_IDLE_DEADBAND_RATIO,
  WELCOME_CEREMONY_DURATION_MS,
  applySettledDeadband,
  buildThermalArcLayout,
  buildTrailArcSegments,
  computeArcDash,
  computeArcLength,
  computeDualDialsMood,
  computeScaleProximity,
  computeThermalVisual,
  createSpringState,
  evaluateWelcomeCeremony,
  getDualThermalRangeSpec,
  quantizeDialAngle,
  shouldRenderDialFrame,
  stepSpring,
} from './dualDialsPhysics';
import { getAtfStatus, getCoolantStatus } from './telemetry';

test('stepSpring smoothly converges from initial state to target without divergence', () => {
  let state = createSpringState(0);
  let settled = false;
  for (let i = 0; i < 180; i++) {
    const res = stepSpring(state, 1, 1 / 60);
    state = res.next;
    if (res.settled) {
      settled = true;
      break;
    }
  }
  assert.equal(settled, true);
  assert.equal(state.value, 1);
  assert.equal(state.velocity, 0);

  // Large dt spikes are clamped safely and sub-stepped consistently
  const clamped = stepSpring(createSpringState(0), 1, 2.5);
  assert.ok(clamped.next.value > 0.2 && clamped.next.value < 0.85);

  // 20 FPS sub-stepping reaches >98% within 550ms (11 frames at 50ms)
  let lowFps = createSpringState(0);
  for (let i = 0; i < 11; i++) {
    lowFps = stepSpring(lowFps, 1, 0.05).next;
  }
  assert.ok(lowFps.value > 0.98 && lowFps.value <= 1.03);
});

test('computeDualDialsMood transitions smoothly from cool blue to amber-red above 5500 RPM or 75% load', () => {
  const cruise = computeDualDialsMood(2900, 32, 'cyan', true);
  assert.equal(cruise.sportBlend, 0);
  assert.equal(cruise.redlineProximity, 0);
  assert.equal(cruise.isShiftPulseActive, false);
  assert.ok(cruise.accentRgb.b > cruise.accentRgb.r);

  const highLoad = computeDualDialsMood(3400, 88, 'cyan', true);
  assert.ok(highLoad.sportBlend > 0.5);
  assert.ok(highLoad.accentRgb.r > cruise.accentRgb.r);

  const redline = computeDualDialsMood(7100, 92, 'cyan', true);
  assert.equal(redline.sportBlend, 1);
  assert.ok(redline.redlineProximity > 0.85);
  assert.equal(redline.isShiftPulseActive, true);
  assert.equal(redline.shiftLightIntensity, 1);
  assert.ok(redline.accentRgb.r > 200 && redline.accentRgb.b < 100);
});

test('computeScaleProximity peaks at needle angle and decays smoothly with distance', () => {
  const exact = computeScaleProximity(220, 220);
  const near = computeScaleProximity(228, 220);
  const far = computeScaleProximity(310, 220);

  assert.equal(exact, 1);
  assert.ok(near > 0.7 && near < 1);
  assert.equal(far, 0);

  // Speedometer major numerals are 22.5 deg apart (0 at 135 deg, 20 at 157.5 deg):
  // with sigma=11, at 0 km/h only '0' is highlighted while adjacent '20' stays unlit (< 0.28).
  const speedZeroAtZero = computeScaleProximity(DUAL_DIAL_START_DEG, DUAL_DIAL_START_DEG, 11);
  const speedTwentyAtZero = computeScaleProximity(DUAL_DIAL_START_DEG + 22.5, DUAL_DIAL_START_DEG, 11);
  const speedMidpoint = computeScaleProximity(DUAL_DIAL_START_DEG + 11.25, DUAL_DIAL_START_DEG, 11);
  assert.equal(speedZeroAtZero, 1);
  assert.ok(speedTwentyAtZero < 0.2);
  assert.ok(speedMidpoint > 0.5);
});

test('buildTrailArcSegments clamps to dial start and increases opacity toward needle tip', () => {
  const empty = buildTrailArcSegments(DUAL_DIAL_START_DEG);
  assert.equal(empty.length, 0);

  const segs = buildTrailArcSegments(260, DUAL_DIAL_START_DEG, 48, 8);
  assert.equal(segs.length, 8);
  assert.ok(segs[0].startDeg >= DUAL_DIAL_START_DEG);
  assert.ok(segs[segs.length - 1].endDeg <= 260);
  assert.ok(segs[segs.length - 1].opacity > segs[0].opacity);
  assert.ok(segs[segs.length - 1].widthFactor > segs[0].widthFactor);
});

test('computeThermalVisual matches shared getCoolantStatus and getAtfStatus logic including dynamic Settings warnC', () => {
  // Coolant: <75 cold, 75..(warnC-1) normal, warnC..(warnC+4) warning, >=warnC+5 critical
  for (const temp of [35, 59, 74, 75, 90, 102, 103, 107, 108, 113]) {
    const visual = computeThermalVisual('coolant', temp, 103, true);
    const shared = getCoolantStatus(temp, 103);
    assert.equal(visual.level, shared.level, `coolant mismatch at ${temp}°C`);
    assert.equal(visual.isCritical, shared.level === 'critical');
  }

  // Respect custom Settings warnC (e.g. 98°C -> warning at 98, critical at 103)
  assert.equal(computeThermalVisual('coolant', 98, 98, true).level, 'warning');
  assert.equal(computeThermalVisual('coolant', 103, 98, true).level, 'critical');

  // ATF: <45 cold, 45..(warnC-1) normal, warnC..(warnC+8) warning, >=warnC+9 critical
  for (const temp of [28, 44, 45, 53, 78, 95, 96, 104, 105, 109]) {
    const visual = computeThermalVisual('atf', temp, 96, true);
    const shared = getAtfStatus(temp, 96);
    assert.equal(visual.level, shared.level, `atf mismatch at ${temp}°C`);
    assert.equal(visual.isCritical, shared.level === 'critical');
  }

  // Respect custom Settings warnC (e.g. 90°C -> warning at 90, critical at 99)
  assert.equal(computeThermalVisual('atf', 90, 90, true).level, 'warning');
  assert.equal(computeThermalVisual('atf', 99, 90, true).level, 'critical');
});

test('buildThermalArcLayout uses 0..115°C (ОЖ) and 0..110°C (АКПП) ranges and adapts to Settings warnC', () => {
  const coolantArc = buildThermalArcLayout('coolant', 90, 103, 110, 174, 20, 0.85);
  assert.equal(coolantArc.segments.length, 20);
  assert.equal(coolantArc.spec.minC, 0);
  assert.equal(coolantArc.spec.maxC, 115);
  assert.ok(coolantArc.ratio > 0.75 && coolantArc.ratio < 0.82);
  const redSegments = coolantArc.segments.filter((s) => s.isRedZone);
  assert.ok(redSegments.length >= 1 && redSegments.length <= 4);
  const lit = coolantArc.segments.filter((s) => s.fill > 0);
  assert.ok(lit.length >= 12);
  assert.ok(lit[lit.length - 1].headFade > lit[0].headFade);
  assert.deepEqual(
    coolantArc.ticks.filter((t) => t.label).map((t) => t.label),
    ['0', '90', '115'],
  );

  const zeroCoolant = buildThermalArcLayout('coolant', 0, 103, 110, 174, 20, 0.85);
  assert.equal(zeroCoolant.ratio, 0);
  assert.equal(zeroCoolant.segments.filter((s) => s.fill > 0).length, 0);

  const atfArc = buildThermalArcLayout('atf', 75, 96, 70, 6, 20, 0.85);
  assert.equal(atfArc.segments.length, 20);
  assert.equal(atfArc.spec.minC, 0);
  assert.equal(atfArc.spec.maxC, 110);
  assert.deepEqual(
    atfArc.ticks.filter((t) => t.label).map((t) => t.label),
    ['0', '80', '110'],
  );

  // When user raises warnC in Settings, ceiling adapts so critical zone remains visible
  const highCoolant = getDualThermalRangeSpec('coolant', 110);
  assert.equal(highCoolant.maxC, 120);
  const highAtf = getDualThermalRangeSpec('atf', 105);
  assert.equal(highAtf.maxC, 120);
});



test('evaluateWelcomeCeremony runs sequential wake-up, needle sweep, and completion cleanly', () => {
  const start = evaluateWelcomeCeremony(0);
  assert.equal(start.isComplete, false);
  assert.equal(start.bezelWake, 0);
  assert.equal(start.sweepOverrideRatio, 0);

  const apex = evaluateWelcomeCeremony(810);
  assert.ok((apex.sweepOverrideRatio ?? 0) > 0.95);
  assert.equal(apex.bezelWake, 1);

  const midReturn = evaluateWelcomeCeremony(1250);
  assert.ok(midReturn.liveBlend > 0 && midReturn.liveBlend < 1);
  assert.ok(midReturn.centerReveal > 0.5);

  const done = evaluateWelcomeCeremony(WELCOME_CEREMONY_DURATION_MS + 50);
  assert.equal(done.isComplete, true);
  assert.equal(done.sweepOverrideRatio, null);
  assert.equal(done.centerReveal, 1);

  const skipped = evaluateWelcomeCeremony(0, true);
  assert.equal(skipped.isComplete, true);
  assert.equal(skipped.liveBlend, 1);
});

test('native 60 Hz pacing avoids 33 ms VSync beat and applies idle deadband only when settled', () => {
  // Default pacing is native VSync (0 ms artificial gate) and continuous sub-pixel angle (0 deg step)
  assert.equal(DIAL_FRAME_INTERVAL_MS, 0);
  assert.equal(DIAL_ANGLE_STEP_DEG, 0);
  assert.equal(shouldRenderDialFrame(116, 100), true);
  assert.equal(shouldRenderDialFrame(132.7, 100), true);
  assert.equal(quantizeDialAngle(135.13), 135.13);

  // Explicit step/interval overrides remain supported
  assert.equal(quantizeDialAngle(135.13, 0.25), 135.25);
  assert.equal(shouldRenderDialFrame(116, 100, 33), false);
  assert.equal(shouldRenderDialFrame(133, 100, 33), true);

  // Idle deadband absorbs small ECU wander (±10 RPM) ONLY when spring is settled
  const idleBase = 700 / 8000;
  const idleJitter = 710 / 8000;
  assert.equal(
    applySettledDeadband(idleBase, idleJitter, true, RPM_IDLE_DEADBAND_RATIO),
    idleBase,
  );
  // While moving (not settled), every update passes through immediately with zero lag
  assert.equal(
    applySettledDeadband(idleBase, idleJitter, false, RPM_IDLE_DEADBAND_RATIO),
    idleJitter,
  );
  // Larger throttle blip exceeds deadband even when settled
  const throttleBlip = 760 / 8000;
  assert.equal(
    applySettledDeadband(idleBase, throttleBlip, true, RPM_IDLE_DEADBAND_RATIO),
    throttleBlip,
  );
  // Exact zero always passes through so engine-off reaches 0 cleanly
  assert.equal(
    applySettledDeadband(10 / 8000, 0, true, RPM_IDLE_DEADBAND_RATIO),
    0,
  );
});

test('computeArcDash produces non-negative stroke-dashoffset geometry for active and trailing arcs', () => {
  const innerLen = computeArcLength(102, DUAL_DIAL_SWEEP_DEG);
  assert.ok(Math.abs(innerLen - 480.66) < 0.05);

  // Hidden at zero / sub-pixel
  const empty = computeArcDash(innerLen, 0, 0.0005);
  assert.equal(empty.visible, false);

  // Active inner arc from 0 to 50% keeps constant dasharray and shifts dashoffset to half length
  const half = computeArcDash(innerLen, 0, 0.5);
  assert.equal(half.visible, true);
  assert.equal(half.dasharray, `${innerLen.toFixed(2)} ${(innerLen + 20).toFixed(2)}`);
  assert.ok(Math.abs(Number(half.dashoffset) - innerLen * 0.5) < 0.05);

  // Full active arc has 0 dashoffset
  const full = computeArcDash(innerLen, 0, 1);
  assert.equal(full.visible, true);
  assert.equal(Number(full.dashoffset), 0);

  // Trailing arc [0.50..0.65] has positive dashoffset and exact segment length
  const trail = computeArcDash(innerLen, 0.5, 0.65);
  assert.equal(trail.visible, true);
  const [dashPart, gapPart] = trail.dasharray.split(' ').map(Number);
  assert.ok(Math.abs(dashPart - innerLen * 0.15) < 0.05);
  assert.ok(Math.abs(gapPart - (innerLen + 20)) < 0.05);
  const offset = Number(trail.dashoffset);
  assert.ok(offset > 0);
  // Pattern wraps back to 0 right at startLen (0.5 * innerLen)
  const period = dashPart + gapPart;
  assert.ok(Math.abs((offset + innerLen * 0.5) - period) < 0.05);
});
