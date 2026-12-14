import { useMemo, type CSSProperties } from 'react';
import {
  buildThermalArcLayout,
  computeScaleProximity,
  computeThermalVisual,
  getDualThermalRangeSpec,
  rgbToCss,
} from '../../utils/dualDialsPhysics';
import { describeSvgArc, polarToCartesian } from '../../utils/fullscreenDash';

interface DualThermalArcProps {
  uid: string;
  kind: 'coolant' | 'atf';
  /** Spring-smoothed temperature for fluid 60 FPS segment & color transitions */
  smoothedTempC: number;
  /** Real rounded integer telemetry temperature displayed numerically */
  displayTempC: number;
  warnC: number;
  reveal: number;
  isDark: boolean;
  glowEnabled: boolean;
  readoutFontStyle?: CSSProperties;
}

const ARC_RADIUS = 219;
const CHANNEL_INNER_R = 211;
const CHANNEL_OUTER_R = 227;
const BEZEL_REFLECT_R = 203.2;

// Both arcs sweep concentrically UPWARD from bottom (cold) to horizontal midline (hot/overheat)
const COOLANT_ARC_START = 110;
const COOLANT_ARC_END = 174;
const ATF_ARC_START = 70;
const ATF_ARC_END = 6;

/**
 * Recessed OEM curved thermal sub-gauge (Audi Virtual Cockpit / Porsche / Mercedes style):
 * - Brushed gunmetal framed recessed trough with inner AO shadow & smoked glass specular highlight
 * - 20 recessed LED micro-segments with thin optical slits & upper ruby overheat zone
 * - Head-to-tail luminous attenuation + bright white-core leading tip
 * - Subtle colored reflection cast onto adjacent main dial bezel edge & nearby calibration ticks
 * - Minimalist ISO automotive vector icon (coolant thermometer+waves / ATF gear+thermometer)
 * - Refined typographic hierarchy with tabular-nums and subdued °C symbol
 */
export function DualThermalArc({
  uid,
  kind,
  smoothedTempC,
  displayTempC,
  warnC,
  reveal,
  isDark,
  glowEnabled,
  readoutFontStyle,
}: DualThermalArcProps) {
  const isCoolant = kind === 'coolant';
  const id = (name: string) => `${uid}-th-${kind}-${name}`;

  const startDeg = isCoolant ? COOLANT_ARC_START : ATF_ARC_START;
  const endDeg = isCoolant ? COOLANT_ARC_END : ATF_ARC_END;

  const thermal = useMemo(
    () => computeThermalVisual(kind, smoothedTempC, warnC, isDark),
    [kind, smoothedTempC, warnC, isDark],
  );

  const rangeSpec = useMemo(
    () => getDualThermalRangeSpec(kind, warnC),
    [kind, warnC],
  );

  // During Welcome Ceremony reveal, smoothly sweep visible temperature up from minC
  const effectiveTempC =
    reveal >= 0.999
      ? smoothedTempC
      : rangeSpec.minC + (smoothedTempC - rangeSpec.minC) * reveal;

  const layout = useMemo(
    () => buildThermalArcLayout(kind, effectiveTempC, warnC, startDeg, endDeg, 20, 0.85),
    [kind, effectiveTempC, warnC, startDeg, endDeg],
  );

  // Outer gunmetal housing extends 1.5° past segments for clean machined rounded end-caps
  const dir = endDeg > startDeg ? 1 : -1;
  const housingStartDeg = startDeg - dir * 1.4;
  const housingEndDeg = endDeg + dir * 1.4;

  const tipInner = polarToCartesian(240, 240, ARC_RADIUS - 4.8, layout.tipAngleDeg);
  const tipOuter = polarToCartesian(240, 240, ARC_RADIUS + 4.8, layout.tipAngleDeg);
  const tipCenter = polarToCartesian(240, 240, ARC_RADIUS, layout.tipAngleDeg);

  // OEM end-cap C / H mark coordinates (symmetrically mirroring left & right arcs)
  const coldMarkPos = polarToCartesian(240, 240, ARC_RADIUS, startDeg - dir * 5.6);
  const hotMarkPos = polarToCartesian(240, 240, ARC_RADIUS, endDeg + dir * 5.6);

  // Subtle numeric range endpoints spaced cleanly beyond C / H
  const minLabelPos = polarToCartesian(240, 240, ARC_RADIUS, startDeg - dir * 10.6);
  const maxLabelPos = polarToCartesian(240, 240, ARC_RADIUS, endDeg + dir * 10.6);

  // Keep left ОЖ lockup right edge symmetrically ~13-14px from the left arc rim
  const coolantReadoutX =
    displayTempC >= 100 || displayTempC <= -10
      ? 22
      : displayTempC >= 10 || displayTempC < 0
        ? 34
        : 46;

  const labelText = isCoolant ? 'ОЖ' : 'АКПП';
  const readoutTextColor = thermal.isCritical ? thermal.rubyColor : 'var(--text-primary)';

  return (
    <g
      data-testid={`dual-thermal-${kind}`}
      data-thermal-level={thermal.level}
      opacity={0.18 + reveal * 0.82}
    >
      <defs>
        {/* Brushed gunmetal metallic bezel framing the recessed thermal trough */}
        <linearGradient
          id={id('frame')}
          x1={isCoolant ? '10%' : '90%'}
          y1="20%"
          x2={isCoolant ? '75%' : '25%'}
          y2="95%"
        >
          <stop offset="0%" stopColor={isDark ? '#6f8096' : '#64748b'} />
          <stop offset="45%" stopColor={isDark ? '#273140' : '#94a3b8'} />
          <stop offset="100%" stopColor={isDark ? '#54647a' : '#475569'} />
        </linearGradient>

        {/* Subtle smoked glass specular highlight across the curved trough */}
        <linearGradient
          id={id('glass')}
          x1={isCoolant ? '0%' : '100%'}
          y1="0%"
          x2={isCoolant ? '100%' : '0%'}
          y2="100%"
        >
          <stop offset="0%" stopColor="#e2eeff" stopOpacity={isDark ? 0.16 : 0.62} />
          <stop offset="55%" stopColor="#ffffff" stopOpacity={isDark ? 0.04 : 0.16} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* 1. Ambient Optical Reflection onto Adjacent Main Dial Bezel Edge */}
      {glowEnabled && layout.ratio > 0.02 && (
        <g aria-hidden="true">
          <path
            d={describeSvgArc(240, 240, BEZEL_REFLECT_R, startDeg, layout.tipAngleDeg)}
            fill="none"
            stroke={thermal.color}
            strokeWidth="3.6"
            strokeLinecap="round"
            opacity={isDark ? 0.24 + thermal.overheatIntensity * 0.22 : 0.12}
          />
          <path
            d={describeSvgArc(
              240,
              240,
              BEZEL_REFLECT_R - 1.4,
              startDeg + (layout.tipAngleDeg - startDeg) * 0.45,
              layout.tipAngleDeg,
            )}
            fill="none"
            stroke={thermal.coreColor}
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity={isDark ? 0.44 : 0.18}
          />
        </g>
      )}

      {/* 2. Recessed Machined Channel Housing (Brushed Gunmetal Rim + Deep AO Trough) */}
      <g aria-hidden="true">
        {/* Outer cast shadow embedding trough into cockpit panel */}
        <path
          d={describeSvgArc(240, 240, ARC_RADIUS + 0.8, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(15, 23, 42, 0.16)'}
          strokeWidth="19"
          strokeLinecap="round"
        />
        {/* Brushed gunmetal outer bezel shell */}
        <path
          d={describeSvgArc(240, 240, ARC_RADIUS, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={`url(#${id('frame')})`}
          strokeWidth="16.4"
          strokeLinecap="round"
        />
        {/* Deep recessed trough floor (ambient occlusion cavity) */}
        <path
          d={describeSvgArc(240, 240, ARC_RADIUS, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? '#05080f' : '#cbd5e1'}
          strokeWidth="13.4"
          strokeLinecap="round"
        />
        {/* Inner trough AO shadow bevel */}
        <path
          d={describeSvgArc(240, 240, CHANNEL_INNER_R + 0.5, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(0, 0, 0, 0.82)' : 'rgba(15, 23, 42, 0.2)'}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {/* Outer rim subtle metallic catch-light */}
        <path
          d={describeSvgArc(240, 240, CHANNEL_OUTER_R + 0.5, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={isDark ? 'rgba(203, 219, 240, 0.14)' : 'rgba(255, 255, 255, 0.62)'}
          strokeWidth="0.9"
          strokeLinecap="round"
        />
      </g>

      {/* 3. Multi-Segment Optical LED Lightguide (Visible Recessed Inactive Micro-Blocks + Active Volumetric Fill) */}
      <g aria-hidden="true">
        {/* Soft continuous volumetric glow bed underneath active segments */}
        {glowEnabled && isDark && layout.ratio > 0.01 && (
          <path
            d={describeSvgArc(240, 240, ARC_RADIUS, startDeg, layout.tipAngleDeg)}
            fill="none"
            stroke={thermal.color}
            strokeWidth="12.5"
            strokeLinecap="round"
            opacity={thermal.isCritical ? 0.34 : 0.2}
            className={thermal.isCritical ? 'dual-thermal-crit-pulse' : undefined}
          />
        )}

        {layout.segments.map((seg) => {
          const segPath = describeSvgArc(240, 240, ARC_RADIUS, seg.startDeg, seg.endDeg);
          const isLit = seg.fill > 0.02;

          // Inactive dark recessed micro-segment (muted dark ruby in top overheat zone)
          const inactiveFill = seg.isRedZone
            ? isDark
              ? `rgba(175, 24, 56, ${(0.28 + thermal.overheatIntensity * 0.52).toFixed(2)})`
              : `rgba(190, 18, 60, ${(0.18 + thermal.overheatIntensity * 0.35).toFixed(2)})`
            : isDark
              ? '#141c2a'
              : '#dfe7f0';

          const activeColor = seg.isRedZone ? thermal.rubyColor : thermal.color;
          const activeOpacity = Math.min(1, (0.34 + seg.headFade * 0.66) * Math.min(1, seg.fill * 1.15));

          return (
            <g key={seg.index}>
              {/* Always-visible recessed dark LED micro-segment block */}
              <path
                d={segPath}
                fill="none"
                stroke={inactiveFill}
                strokeWidth="7.4"
                strokeLinecap="butt"
                className={
                  seg.isRedZone && thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined
                }
              />

              {/* Subtle recessed specular crease on unlit micro-blocks */}
              {!isLit && (
                <path
                  d={describeSvgArc(240, 240, ARC_RADIUS - 2.3, seg.startDeg, seg.endDeg)}
                  fill="none"
                  stroke={isDark ? 'rgba(226, 238, 255, 0.055)' : 'rgba(255, 255, 255, 0.45)'}
                  strokeWidth="0.9"
                  strokeLinecap="butt"
                />
              )}

              {/* Lit optical LED lightguide segment with head-to-tail gradient attenuation */}
              {isLit && (
                <>
                  {glowEnabled && isDark && (
                    <path
                      d={segPath}
                      fill="none"
                      stroke={activeColor}
                      strokeWidth="10.2"
                      strokeLinecap="butt"
                      opacity={activeOpacity * 0.28}
                    />
                  )}
                  <path
                    d={segPath}
                    fill="none"
                    stroke={activeColor}
                    strokeWidth="7.4"
                    strokeLinecap="butt"
                    opacity={activeOpacity}
                  />
                  {/* Inner bright optical fiber highlight along each lit segment */}
                  <path
                    d={describeSvgArc(240, 240, ARC_RADIUS - 1.4, seg.startDeg, seg.endDeg)}
                    fill="none"
                    stroke={thermal.coreColor}
                    strokeWidth="1.6"
                    strokeLinecap="butt"
                    opacity={activeOpacity * (isDark ? 0.58 : 0.4)}
                  />
                </>
              )}

              {/* Extra vivid ruby flare on top overheat zone as temperature approaches critical */}
              {seg.isRedZone && thermal.overheatIntensity > 0.35 && (
                <path
                  d={segPath}
                  fill="none"
                  stroke={thermal.rubyColor}
                  strokeWidth={isLit ? 9.6 : 7.8}
                  strokeLinecap="butt"
                  opacity={thermal.overheatIntensity * (thermal.isCritical ? 0.78 : 0.42)}
                  className={thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined}
                />
              )}
            </g>
          );
        })}

        {/* Crisp High-Intensity Leading Optical Tip (marks exact continuous temperature) */}
        {layout.ratio > 0.005 && (
          <g>
            {glowEnabled && (
              <circle
                cx={tipCenter.x}
                cy={tipCenter.y}
                r="8.2"
                fill={thermal.isCritical ? thermal.rubyColor : thermal.color}
                opacity={isDark ? 0.42 : 0.22}
              />
            )}
            <line
              x1={tipInner.x}
              y1={tipInner.y}
              x2={tipOuter.x}
              y2={tipOuter.y}
              stroke={thermal.isCritical ? thermal.rubyColor : thermal.color}
              strokeWidth="4.4"
              strokeLinecap="round"
              opacity={0.95}
            />
            <line
              x1={tipInner.x}
              y1={tipInner.y}
              x2={tipOuter.x}
              y2={tipOuter.y}
              stroke="#ffffff"
              strokeWidth="2"
              strokeLinecap="round"
              opacity={isDark ? 0.96 : 0.88}
            />
          </g>
        )}

        {/* Translucent Smoked Glass Seal Specular Highlight along curved channel */}
        <path
          d={describeSvgArc(240, 240, ARC_RADIUS - 4.6, housingStartDeg, housingEndDeg)}
          fill="none"
          stroke={`url(#${id('glass')})`}
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </g>

      {/* 4. Precision Calibration Ticks & Subtle Numeric Range Marks (0/90/115 & 0/80/110) */}
      <g aria-hidden="true">
        {layout.ticks.map((tick) => {
          const proximity = computeScaleProximity(tick.deg, layout.tipAngleDeg, 10);
          const p1 = polarToCartesian(240, 240, CHANNEL_OUTER_R + 2.2, tick.deg);
          const p2 = polarToCartesian(
            240,
            240,
            CHANNEL_OUTER_R + (tick.isMajor ? 6.8 : 4.2),
            tick.deg,
          );
          const stroke = tick.isRedZone
            ? thermal.rubyColor
            : proximity > 0.28
              ? thermal.color
              : isDark
                ? '#5f6f86'
                : '#64748b';
          const opacity = tick.isRedZone
            ? 0.65 + thermal.overheatIntensity * 0.35
            : Math.min(1, (tick.isMajor ? 0.72 : 0.38) + proximity * 0.55);

          return (
            <g key={tick.tempC}>
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={stroke}
                strokeWidth={tick.isMajor ? 1.55 : 0.95}
                strokeLinecap="round"
                opacity={opacity}
              />
              {/* Midpoint numeric label (90°C for ОЖ / 80°C for АКПП) outside the diagonal curve */}
              {tick.label && tick.tempC === layout.spec.majorMarksC[1] && (() => {
                const lp = polarToCartesian(240, 240, CHANNEL_OUTER_R + 13.5, tick.deg);
                return (
                  <text
                    x={lp.x}
                    y={lp.y + 3.2}
                    className="font-telemetry tabular-nums"
                    fontSize="10"
                    textAnchor={isCoolant ? 'end' : 'start'}
                    fill={
                      proximity > 0.35
                        ? isDark
                          ? '#e6edf5'
                          : thermal.color
                        : isDark
                          ? '#64748b'
                          : '#475569'
                    }
                    opacity={0.74 + proximity * 0.26}
                  >
                    {tick.label}
                  </text>
                );
              })()}
            </g>
          );
        })}

        {/* Subtle OEM Cold (C) & Hot (H) end-cap marks */}
        <text
          data-testid={`dual-thermal-${kind}-mark-c`}
          x={coldMarkPos.x}
          y={coldMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={isDark ? '#788da8' : '#64748b'}
          opacity={0.72}
        >
          C
        </text>
        <text
          data-testid={`dual-thermal-${kind}-mark-h`}
          x={hotMarkPos.x}
          y={hotMarkPos.y + 3.5}
          className="font-ui"
          fontSize="10.5"
          fontWeight="700"
          textAnchor="middle"
          fill={thermal.rubyColor}
          opacity={0.62 + thermal.overheatIntensity * 0.3}
        >
          H
        </text>

        {/* Bottom Range Label (0 for ОЖ / 0 for АКПП) */}
        <text
          x={minLabelPos.x}
          y={minLabelPos.y + 3.5}
          className="font-telemetry tabular-nums"
          fontSize="9.5"
          textAnchor="middle"
          fill={isDark ? '#64748b' : '#475569'}
          opacity={0.62}
        >
          {layout.spec.majorMarksC[0]}
        </text>

        {/* Top Overheat Range Label (115 for ОЖ / 110 for АКПП, adapts to Settings warnC) */}
        <text
          x={maxLabelPos.x}
          y={maxLabelPos.y + 3.5}
          className="font-telemetry tabular-nums"
          fontSize="9.5"
          textAnchor="middle"
          fill={thermal.rubyColor}
          opacity={0.62 + thermal.overheatIntensity * 0.28}
        >
          {layout.spec.majorMarksC[2]}
        </text>
      </g>

      {/* 5. Automotive ISO Vector Icon + Refined Digital Readout Lockup */}
      {isCoolant ? (
        <g transform={`translate(${coolantReadoutX}, 449)`} data-testid="dual-thermal-coolant-readout">
          {/* Subtle recessed ambient glow behind ISO coolant icon */}
          {glowEnabled && isDark && (
            <circle
              cx="9"
              cy="10"
              r="11.5"
              fill={rgbToCss(thermal.rgb, thermal.isCritical ? 0.36 : 0.14)}
              className={thermal.isCritical ? 'dual-thermal-crit-pulse' : undefined}
              aria-hidden="true"
            />
          )}
          {/* Minimalist ISO 7000-0246 Coolant Icon (Thermometer + Dual Coolant Waves) */}
          <g
            aria-hidden="true"
            stroke={thermal.color}
            fill="none"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined}
          >
            {/* Thermometer stem & scale ticks */}
            <path d="M 9 2.2 V 11.4" />
            <path d="M 9 4.5 H 12.2" strokeWidth="1.25" />
            <path d="M 9 7.2 H 12.2" strokeWidth="1.25" />
            <path d="M 9 9.8 H 11.5" strokeWidth="1.25" />
            {/* Thermometer bulb */}
            <circle cx="9" cy="12.6" r="2.0" fill={thermal.color} stroke="none" />
            {/* Coolant liquid waves */}
            <path d="M 1.8 14.5 Q 4 13.1 6.2 14.5 M 11.8 14.5 Q 14 13.1 16.2 14.5" strokeWidth="1.35" />
            <path d="M 2.5 17.6 Q 5.7 16.2 9 17.6 Q 12.3 19 15.5 17.6" strokeWidth="1.35" />
          </g>

          {/* Quiet Label + High-Contrast Tabular Value + Subdued °C */}
          <text x="23" y="15.5" className="font-ui" textAnchor="start">
            <tspan
              fontSize="12"
              fontWeight="600"
              letterSpacing="0.08em"
              fill={thermal.color}
              opacity={0.9}
            >
              {labelText}
            </tspan>
            <tspan
              dx="6"
              className="font-telemetry tabular-nums"
              fontSize="22.5"
              fill={readoutTextColor}
              style={readoutFontStyle}
            >
              {displayTempC}
            </tspan>
            <tspan
              dx="2.5"
              className="font-ui"
              fontSize="12.5"
              fontWeight="600"
              fill={thermal.isCritical ? thermal.rubyColor : 'var(--text-secondary)'}
              opacity={0.78}
            >
              °C
            </tspan>
          </text>
        </g>
      ) : (
        <g transform="translate(346, 449)" data-testid="dual-thermal-atf-readout">
          {/* Fixed-anchor ISO ATF Icon (Precision Gear Housing + Inner Thermometer) */}
          {glowEnabled && isDark && (
            <circle
              cx="9"
              cy="10"
              r="11.5"
              fill={rgbToCss(thermal.rgb, thermal.isCritical ? 0.36 : 0.14)}
              className={thermal.isCritical ? 'dual-thermal-crit-pulse' : undefined}
              aria-hidden="true"
            />
          )}
          <g
            aria-hidden="true"
            stroke={thermal.color}
            fill="none"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={thermal.isCritical ? 'dual-thermal-icon-pulse' : undefined}
          >
            {/* Precision gear ring + 8 subtle teeth */}
            <circle cx="9" cy="10" r="6.2" />
            <path d="M 9 1.6 V 3.4 M 9 16.6 V 18.4 M 0.6 10 H 2.4 M 15.6 10 H 17.4" strokeWidth="1.65" />
            <path d="M 3.1 4.1 L 4.4 5.4 M 13.6 14.6 L 14.9 15.9 M 14.9 4.1 L 13.6 5.4 M 4.4 14.6 L 3.1 15.9" strokeWidth="1.5" />
            {/* Miniature thermometer centered inside gear */}
            <path d="M 9 6.2 V 11.4" strokeWidth="1.45" />
            <circle cx="9" cy="12.2" r="1.6" fill={thermal.color} stroke="none" />
          </g>

          {/* Quiet Label + High-Contrast Tabular Value + Subdued °C */}
          <text x="23" y="15.5" className="font-ui" textAnchor="start">
            <tspan
              fontSize="12"
              fontWeight="600"
              letterSpacing="0.08em"
              fill={thermal.color}
              opacity={0.9}
            >
              {labelText}
            </tspan>
            <tspan
              dx="6"
              className="font-telemetry tabular-nums"
              fontSize="22.5"
              fill={readoutTextColor}
              style={readoutFontStyle}
            >
              {displayTempC}
            </tspan>
            <tspan
              dx="2.5"
              className="font-ui"
              fontSize="12.5"
              fontWeight="600"
              fill={thermal.isCritical ? thermal.rubyColor : 'var(--text-secondary)'}
              opacity={0.78}
            >
              °C
            </tspan>
          </text>
        </g>
      )}
    </g>
  );
}
