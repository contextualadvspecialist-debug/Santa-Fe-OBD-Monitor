import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  DIAL_LABEL_ATLAS_ROW,
  DIAL_LABEL_ATLAS_ROWS,
  DIAL_VIEWBOX_HEIGHT,
  DIAL_VIEWBOX_WIDTH,
  SAPPHIRE_OVERLAY_BBOX,
  SCALE_LIGHTING_THRESHOLDS,
  clampDialDpr,
  computeDialAtlasLayout,
  computeDialCanvasMetrics,
  createLiveScaleLighting,
  createScaleHysteresisState,
  evaluateScaleLighting,
  renderDynamicDialCanvas,
  svgBboxLinearGradientPoints,
  type DialAtlasLayout,
  type DialLabelAtlas,
  type DynamicDialFrameOptions,
  type LiveScaleLighting,
  type SharedGlareSprite,
} from './dualDialCanvasRenderer';
import { DUAL_DIAL_START_DEG, DUAL_DIAL_SWEEP_DEG } from '../../utils/dualDialsPhysics';

test('clampDialDpr keeps DPR within [1, 1.5] so Mali-G52 never undersamples or oversamples', () => {
  assert.equal(clampDialDpr(undefined), 1);
  assert.equal(clampDialDpr(NaN), 1);
  assert.equal(clampDialDpr(0.75), 1);
  assert.equal(clampDialDpr(1), 1);
  assert.equal(clampDialDpr(1.25), 1.25);
  assert.equal(clampDialDpr(2), 1.5);
  assert.equal(clampDialDpr(3), 1.5);
});

test('computeDialCanvasMetrics preserves 454:480 aspect ratio and caps VRAM across 4 canvases <= ~8 MB', () => {
  // Teyes CC3 1280x720 with chrome visible (~502x644 dial box, dpr=1)
  const cc3 = computeDialCanvasMetrics(502, 644, 1);
  assert.equal(cc3.stageWidth, 502);
  assert.equal(cc3.stageHeight, Math.round(502 * (DIAL_VIEWBOX_HEIGHT / DIAL_VIEWBOX_WIDTH)));
  assert.ok(cc3.renderScale >= 1 && cc3.renderScale <= 1.5);

  // Height-constrained viewport (e.g. 600x480, dpr=2 desktop HiDPI)
  const hidpi = computeDialCanvasMetrics(600, 480, 2);
  assert.equal(hidpi.stageHeight, 480);
  assert.equal(hidpi.stageWidth, 454);
  assert.equal(hidpi.renderScale, 1.5);
  assert.equal(hidpi.pixelWidth, Math.round(DIAL_VIEWBOX_WIDTH * 1.5));
  assert.equal(hidpi.pixelHeight, Math.round(DIAL_VIEWBOX_HEIGHT * 1.5));

  // Total RGBA memory for all 4 canvases (2 static + 2 dynamic) stays <= 8.5 MB
  const totalBytes = hidpi.pixelWidth * hidpi.pixelHeight * 4 * 4;
  assert.ok(totalBytes <= 8.5 * 1024 * 1024, `Total VRAM ${totalBytes} bytes exceeds 8.5 MB budget`);
});

test('svgBboxLinearGradientPoints reproduces SVG objectBoundingBox gradient stops over non-square bboxes', () => {
  // Sapphire glare gradient: x1=18% y1=4% x2=72% y2=68% over polygon bbox 55.4,101.1,314.3,131.8
  const minX = 55.4;
  const minY = 101.1;
  const width = 314.3;
  const height = 131.8;
  const [x1, y1, x2, y2] = svgBboxLinearGradientPoints(minX, minY, width, height, 0.18, 0.04, 0.72, 0.68);

  // Canvas gradient offset t(p) = ((p - p1) . (p2 - p1)) / |p2 - p1|^2
  const canvasT = (px: number, py: number) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    return ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy);
  };
  // SVG objectBoundingBox t(p) in normalized bbox space
  const svgT = (px: number, py: number) => {
    const u = (px - minX) / width;
    const v = (py - minY) / height;
    const vx = 0.72 - 0.18;
    const vy = 0.68 - 0.04;
    return ((u - 0.18) * vx + (v - 0.04) * vy) / (vx * vx + vy * vy);
  };

  const samples: Array<[number, number]> = [
    [55.4, 195.1],
    [70, 200],
    [100, 200],
    [129, 173],
    [150, 220],
    [200, 200],
    [300, 180],
    [368, 109],
  ];
  for (const [px, py] of samples) {
    assert.ok(Math.abs(canvasT(px, py) - svgT(px, py)) < 1e-9, `gradient offset mismatch at ${px},${py}`);
  }
  // Left wedge region of the polygon must land past the 56% transparent stop
  assert.ok(svgT(100, 200) > 0.56);
  assert.ok(canvasT(100, 200) > 0.56);

  // Square bbox (circles) is an equivalent gradient line with identical offsets
  const sq = svgBboxLinearGradientPoints(100, 100, 200, 200, 0.1, 0.2, 0.9, 0.8);
  const sqDx = sq[2] - sq[0];
  const sqDy = sq[3] - sq[1];
  for (const [px, py] of [[100, 100], [120, 140], [250, 260]] as Array<[number, number]>) {
    const t = ((px - sq[0]) * sqDx + (py - sq[1]) * sqDy) / (sqDx * sqDx + sqDy * sqDy);
    const u = (px - 100) / 200;
    const v = (py - 100) / 200;
    const expected = ((u - 0.1) * 0.8 + (v - 0.2) * 0.6) / (0.8 * 0.8 + 0.6 * 0.6);
    assert.ok(Math.abs(t - expected) < 1e-9);
  }
});

function angleForValue(kind: 'speed' | 'rpm', value: number): number {
  const th = SCALE_LIGHTING_THRESHOLDS[kind];
  return DUAL_DIAL_START_DEG + (value / th.maxValue) * DUAL_DIAL_SWEEP_DEG;
}

test('evaluateScaleLighting applies legacy tick/label thresholds with hysteresis and jump reset', () => {
  const speedHyst = createScaleHysteresisState();
  const speedOut = createLiveScaleLighting();

  // 19.2 km/h: tick 20 is not lit (needs >= 19.5), label 20 is lit (needs >= 19)
  evaluateScaleLighting('speed', angleForValue('speed', 19.2), speedHyst, speedOut);
  assert.equal(speedOut.passedTickCount, 4); // 0, 5, 10, 15
  assert.equal(speedOut.passedLabelCount, 2); // 0, 20

  // 19.6 km/h: tick 20 turns on
  evaluateScaleLighting('speed', angleForValue('speed', 19.6), speedHyst, speedOut);
  assert.equal(speedOut.passedTickCount, 5);

  // 19.3 km/h: tick 20 stays lit (off only below 19.1), label 20 stays lit (off below 18.5)
  evaluateScaleLighting('speed', angleForValue('speed', 19.3), speedHyst, speedOut);
  assert.equal(speedOut.passedTickCount, 5);
  assert.equal(speedOut.passedLabelCount, 2);

  // 18.8 km/h: label 20 remains lit via off-threshold (18.8 + 1.5 >= 20)
  evaluateScaleLighting('speed', angleForValue('speed', 18.8), speedHyst, speedOut);
  assert.equal(speedOut.passedLabelCount, 2);

  // 18.4 km/h: label 20 turns off; 19.0 km/h turns tick 20 off
  evaluateScaleLighting('speed', angleForValue('speed', 18.4), speedHyst, speedOut);
  assert.equal(speedOut.passedLabelCount, 1);
  evaluateScaleLighting('speed', angleForValue('speed', 18.9), speedHyst, speedOut);
  assert.equal(speedOut.passedTickCount, 4);

  // RPM: tick 4.0k on >= 3.96, off < 3.92; label 4k on >= 3.92, off < 3.86
  const rpmHyst = createScaleHysteresisState();
  const rpmOut = createLiveScaleLighting();
  evaluateScaleLighting('rpm', angleForValue('rpm', 3.93), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 20); // 0..3.8
  assert.equal(rpmOut.passedLabelCount, 5); // 0..4
  evaluateScaleLighting('rpm', angleForValue('rpm', 3.97), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 21); // 4.0 on
  assert.equal(rpmOut.passedLabelCount, 5);
  evaluateScaleLighting('rpm', angleForValue('rpm', 3.94), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 21); // stays lit within hysteresis band
  evaluateScaleLighting('rpm', angleForValue('rpm', 3.9), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 20); // off below 3.92
  assert.equal(rpmOut.passedLabelCount, 5); // label stays lit until 3.85 (off < 3.86)
  evaluateScaleLighting('rpm', angleForValue('rpm', 3.85), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedLabelCount, 4);

  // Large jump > 30° snaps counts directly to new position
  evaluateScaleLighting('rpm', angleForValue('rpm', 6.0), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 31); // 0..6.0 inclusive
  assert.equal(rpmOut.passedLabelCount, 7); // 0..6
  evaluateScaleLighting('rpm', angleForValue('rpm', 1.0), rpmHyst, rpmOut);
  assert.equal(rpmOut.passedTickCount, 6); // 0..1.0
  assert.equal(rpmOut.passedLabelCount, 2); // 0, 1
});

test('near-needle windows stay O(1)-bounded and always contain the needle index', () => {
  for (const kind of ['speed', 'rpm'] as const) {
    const hyst = createScaleHysteresisState();
    const out = createLiveScaleLighting();
    const th = SCALE_LIGHTING_THRESHOLDS[kind];
    const tickCount = kind === 'speed' ? 49 : 41;
    const labelCount = kind === 'speed' ? 13 : 9;
    const tickStep = DUAL_DIAL_SWEEP_DEG / (tickCount - 1);
    const labelStep = DUAL_DIAL_SWEEP_DEG / (labelCount - 1);
    for (const frac of [0, 0.01, 0.37, 0.5, 0.93, 1]) {
      const angle = DUAL_DIAL_START_DEG + frac * DUAL_DIAL_SWEEP_DEG;
      evaluateScaleLighting(kind, angle, hyst, out);
      assert.ok(out.nearTickEnd - out.nearTickStart <= 16);
      assert.ok(out.nearLabelEnd - out.nearLabelStart <= 6);
      const tickIdx = Math.max(
        0,
        Math.min(tickCount - 1, Math.round((angle - DUAL_DIAL_START_DEG) / tickStep)),
      );
      const labelIdx = Math.max(
        0,
        Math.min(labelCount - 1, Math.round((angle - DUAL_DIAL_START_DEG) / labelStep)),
      );
      assert.ok(out.nearTickStart <= tickIdx && tickIdx < out.nearTickEnd);
      assert.ok(out.nearLabelStart <= labelIdx && labelIdx < out.nearLabelEnd);
      assert.ok(out.passedTickCount >= 0 && out.passedTickCount <= tickCount);
      assert.ok(out.passedLabelCount >= 0 && out.passedLabelCount <= labelCount);
    }
    const tp = th.tickSigma;
    const lp = th.labelSigma;
    assert.ok(tp > 0 && lp > 0);
  }
});

test('atlas layout covers 13 baked rows, integer cells, and stays within VRAM budget', () => {
  assert.equal(DIAL_LABEL_ATLAS_ROWS, 13);
  assert.equal(DIAL_LABEL_ATLAS_ROW.accentBase, 3);
  assert.equal(DIAL_LABEL_ATLAS_ROW.glowRubyHot, 12);

  const speed = computeDialAtlasLayout('speed', 1.5, 32, 15, 3);
  assert.equal(speed.cols, 13);
  assert.equal(speed.rows, 13);
  assert.equal(speed.canvasWidth, speed.cellW * speed.cols);
  assert.equal(speed.canvasHeight, speed.cellH * speed.rows);
  assert.ok(Number.isInteger(speed.cellW) && Number.isInteger(speed.cellH));
  assert.ok(speed.anchorOffsetX === speed.cellW / 2);
  assert.ok(speed.anchorOffsetY > 0 && speed.anchorOffsetY < speed.cellH);

  const rpm = computeDialAtlasLayout('rpm', 1.5, 18, 21, 4);
  assert.equal(rpm.cols, 9);
  assert.equal(rpm.rows, 13);
  const atlasBytes = (speed.canvasWidth * speed.canvasHeight + rpm.canvasWidth * rpm.canvasHeight) * 4;
  assert.ok(atlasBytes <= 3 * 1024 * 1024, `Atlas VRAM ${atlasBytes} bytes exceeds 3 MB`);
  // Combined worst-case (4 dial canvases <= 8.5 MB + atlases <= 3 MB + glare <= 1 MB)
  const glareBytes = Math.ceil((SAPPHIRE_OVERLAY_BBOX.width + 4) * 1.5) * Math.ceil((SAPPHIRE_OVERLAY_BBOX.height + 4) * 1.5) * 4;
  assert.ok(glareBytes <= 1 * 1024 * 1024);
});

test('SAPPHIRE_OVERLAY_BBOX contains full glare polygon and upper rim arc top', () => {
  assert.ok(SAPPHIRE_OVERLAY_BBOX.minX <= 55.4);
  assert.ok(SAPPHIRE_OVERLAY_BBOX.maxX >= 383);
  assert.ok(SAPPHIRE_OVERLAY_BBOX.minY <= 52);
  assert.ok(SAPPHIRE_OVERLAY_BBOX.maxY >= 232.9);
  assert.ok(SAPPHIRE_OVERLAY_BBOX.width >= 327 && SAPPHIRE_OVERLAY_BBOX.height >= 180);
});

function makeFakeAtlas(kind: 'speed' | 'rpm', layout: DialAtlasLayout): DialLabelAtlas {
  const cells = Array.from({ length: DIAL_LABEL_ATLAS_ROWS }, (_, row) =>
    Array.from({ length: layout.cols }, (_, col) => ({
      sx: col * layout.cellW,
      sy: row * layout.cellH,
      sw: layout.cellW,
      sh: layout.cellH,
    })),
  );
  return {
    key: `fake-${kind}`,
    kind,
    isDark: true,
    renderScale: layout.anchorOffsetY / layout.baselineLogical,
    layout,
    canvas: { width: layout.canvasWidth, height: layout.canvasHeight } as HTMLCanvasElement,
    cells,
    dispose() {},
  };
}

function makeFakeGlare(): SharedGlareSprite {
  return {
    key: 'fake-glare',
    isDark: true,
    renderScale: 1,
    canvas: { width: 500, height: 280 } as HTMLCanvasElement,
    logicalX: 53.4,
    logicalY: 50,
    logicalWidth: 333,
    logicalHeight: 185,
    dispose() {},
  };
}

function createMockDynamicContext() {
  const calls: string[] = [];
  let shadowBlur = 0;
  let gco = 'source-over';
  const gradient = { addColorStop() {} };
  const ctx: Record<string, unknown> = {
    canvas: { width: 460, height: 512 },
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    stroke() {
      calls.push('stroke');
    },
    fill() {
      calls.push('fill');
    },
    translate() {},
    rotate() {},
    drawImage() {
      calls.push('drawImage');
    },
    createLinearGradient() {
      calls.push('createLinearGradient');
      return gradient;
    },
    createRadialGradient() {
      calls.push('createRadialGradient');
      return gradient;
    },
    fillText() {
      calls.push('fillText');
    },
    strokeText() {
      calls.push('strokeText');
    },
  };
  Object.defineProperty(ctx, 'shadowBlur', {
    get: () => shadowBlur,
    set: (value: number) => {
      shadowBlur = value;
      calls.push('shadowBlur');
    },
  });
  Object.defineProperty(ctx, 'globalCompositeOperation', {
    get: () => gco,
    set: (value: string) => {
      gco = value;
      calls.push('globalCompositeOperation');
    },
  });
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    calls,
  };
}

function makeDynamicOptions(
  kind: 'speed' | 'rpm',
  angleDeg: number,
  atlas: DialLabelAtlas,
  glare: SharedGlareSprite,
  lighting: LiveScaleLighting,
): DynamicDialFrameOptions {
  return {
    kind,
    isDark: true,
    glowEnabled: true,
    renderScale: 1.064,
    ratio: 0.5,
    angleDeg,
    wake: 1,
    sportBlend: 0.4,
    redlineProximity: kind === 'rpm' ? 0.85 : 0.15,
    shiftLightIntensity: kind === 'rpm' ? 0.7 : 0,
    isShiftPulseActive: kind === 'rpm',
    pointerCss: 'rgb(190, 24, 56)',
    accentCss: 'rgb(56, 189, 248)',
    coreCss: 'rgb(242, 249, 255)',
    ambientCss: 'rgb(56, 189, 248)',
    rubyCss: 'rgb(240, 44, 68)',
    textMutedCss: '#647287',
    rpmPointerIsRuby: kind === 'rpm',
    lighting,
    atlas,
    glare,
  };
}

test('dynamic frame uses no fillText/strokeText/shadowBlur/createRadialGradient and blits labels+glare', () => {
  const speedLayout = computeDialAtlasLayout('speed', 1.5, 32, 15, 3);
  const speedAtlas = makeFakeAtlas('speed', speedLayout);
  const glare = makeFakeGlare();
  const speedAngle = angleForValue('speed', 60);
  const speedLighting = createLiveScaleLighting();
  evaluateScaleLighting('speed', speedAngle, createScaleHysteresisState(), speedLighting);
  const speedMock = createMockDynamicContext();
  renderDynamicDialCanvas(
    speedMock.ctx,
    makeDynamicOptions('speed', speedAngle, speedAtlas, glare, speedLighting),
  );
  const forbiddenSpeed = speedMock.calls.filter((c) =>
    ['fillText', 'strokeText', 'shadowBlur', 'createRadialGradient', 'globalCompositeOperation'].includes(c),
  );
  assert.deepEqual(forbiddenSpeed, []);
  const speedBlits = speedMock.calls.filter((c) => c === 'drawImage').length;
  assert.ok(speedBlits >= speedLayout.cols + 1, `speed blits ${speedBlits}`);
  const speedStrokes = speedMock.calls.filter((c) => c === 'stroke').length;
  assert.ok(speedStrokes > 10, `speed strokes ${speedStrokes}`);

  const rpmLayout = computeDialAtlasLayout('rpm', 1.5, 18, 21, 4);
  const rpmAtlas = makeFakeAtlas('rpm', rpmLayout);
  const rpmAngle = angleForValue('rpm', 7.2);
  const rpmLighting = createLiveScaleLighting();
  evaluateScaleLighting('rpm', rpmAngle, createScaleHysteresisState(), rpmLighting);
  const rpmMock = createMockDynamicContext();
  renderDynamicDialCanvas(
    rpmMock.ctx,
    makeDynamicOptions('rpm', rpmAngle, rpmAtlas, glare, rpmLighting),
  );
  const forbiddenRpm = rpmMock.calls.filter((c) =>
    ['fillText', 'strokeText', 'shadowBlur', 'createRadialGradient', 'globalCompositeOperation'].includes(c),
  );
  assert.deepEqual(forbiddenRpm, []);
  const rpmBlits = rpmMock.calls.filter((c) => c === 'drawImage').length;
  assert.ok(rpmBlits >= rpmLayout.cols + 1, `rpm blits ${rpmBlits}`);
  const linearGradients = rpmMock.calls.filter((c) => c === 'createLinearGradient').length;
  assert.equal(linearGradients, 1); // needle gradient only
});
