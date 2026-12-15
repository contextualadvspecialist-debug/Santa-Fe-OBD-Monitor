import { memo } from 'react';

interface DualDialChromeProps {
  uid: string;
  side: 'left' | 'right';
  isDark: boolean;
}

const MICRO_GROOVE_RADII = [118, 125, 132, 139, 146, 153, 160, 167, 174, 181];

/**
 * Memoized static optical layers for each instrument well:
 * - Multi-layer brushed gunmetal/titanium chamfered bezel
 * - Deep recessed ambient occlusion (AO) bowl
 * - OLED radial micro-textured dial substrate with subtle concentric lathe rings
 * - Subtle top-left curved anti-reflective sapphire glass specular sheen
 *
 * Kept strictly memoized so 60 FPS needle & spring updates never touch static chrome geometry.
 */
export const DualDialChrome = memo(function DualDialChrome({
  uid,
  side,
  isDark,
}: DualDialChromeProps) {
  const id = (name: string) => `${uid}-${side}-${name}`;
  const isLeft = side === 'left';

  return (
    <g aria-hidden="true">
      <defs>
        {/* Outer machined chamfer gradient (brushed titanium / gunmetal) */}
        <linearGradient
          id={id('bezel-outer')}
          x1={isLeft ? '14%' : '86%'}
          y1="6%"
          x2={isLeft ? '86%' : '14%'}
          y2="94%"
        >
          <stop offset="0%" stopColor={isDark ? '#8e9eb4' : '#94a3b8'} />
          <stop offset="22%" stopColor={isDark ? '#3a4659' : '#cbd5e1'} />
          <stop offset="48%" stopColor={isDark ? '#6e7e94' : '#64748b'} />
          <stop offset="74%" stopColor={isDark ? '#242d3b' : '#94a3b8'} />
          <stop offset="100%" stopColor={isDark ? '#78889e' : '#475569'} />
        </linearGradient>

        {/* Brushed main gunmetal housing ring */}
        <linearGradient
          id={id('bezel-main')}
          x1={isLeft ? '0%' : '100%'}
          y1="12%"
          x2={isLeft ? '100%' : '0%'}
          y2="88%"
        >
          <stop offset="0%" stopColor={isDark ? '#546378' : '#64748b'} />
          <stop offset="28%" stopColor={isDark ? '#202835' : '#94a3b8'} />
          <stop offset="52%" stopColor={isDark ? '#465469' : '#475569'} />
          <stop offset="78%" stopColor={isDark ? '#19202b' : '#cbd5e1'} />
          <stop offset="100%" stopColor={isDark ? '#5c6b80' : '#475569'} />
        </linearGradient>

        {/* Inner polished chamfer catching cockpit dial light */}
        <linearGradient id={id('bezel-inner-lip')} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor={isDark ? '#c8d6e8' : '#ffffff'} stopOpacity={isDark ? 0.55 : 0.85} />
          <stop offset="45%" stopColor={isDark ? '#3f4d63' : '#94a3b8'} stopOpacity={0.35} />
          <stop offset="100%" stopColor={isDark ? '#9fb2cb' : '#64748b'} stopOpacity={isDark ? 0.45 : 0.65} />
        </linearGradient>

        {/* Deep OLED dial face substrate */}
        <radialGradient id={id('oled-face')} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor={isDark ? '#141c2b' : '#ffffff'} />
          <stop offset="48%" stopColor={isDark ? '#0c121d' : '#f5f8fc'} />
          <stop offset="82%" stopColor={isDark ? '#070b12' : '#e8eef5'} />
          <stop offset="100%" stopColor={isDark ? '#030509' : '#d8e1ec'} />
        </radialGradient>

        {/* Ambient Occlusion recessed perimeter shadow */}
        <radialGradient id={id('recess-ao')} cx="50%" cy="50%" r="50%">
          <stop offset="68%" stopColor="#000000" stopOpacity="0" />
          <stop offset="88%" stopColor="#000000" stopOpacity={isDark ? 0.42 : 0.08} />
          <stop offset="96%" stopColor="#000000" stopOpacity={isDark ? 0.78 : 0.18} />
          <stop offset="100%" stopColor="#000000" stopOpacity={isDark ? 0.92 : 0.28} />
        </radialGradient>

        {/* Inner central recess dish around digital readout */}
        <radialGradient id={id('center-dish')} cx="50%" cy="45%" r="52%">
          <stop offset="0%" stopColor={isDark ? '#131c2b' : '#ffffff'} />
          <stop offset="76%" stopColor={isDark ? '#0a0f18' : '#f1f5f9'} />
          <stop offset="100%" stopColor={isDark ? '#05070c' : '#dde6f0'} />
        </radialGradient>

        {/* Anti-reflective sapphire crystal dome reflection */}
        <linearGradient id={id('sapphire-glare')} x1="18%" y1="4%" x2="72%" y2="68%">
          <stop offset="0%" stopColor={isDark ? '#dbeafe' : '#ffffff'} stopOpacity={isDark ? 0.075 : 0.42} />
          <stop offset="34%" stopColor={isDark ? '#93c5fd' : '#ffffff'} stopOpacity={isDark ? 0.025 : 0.14} />
          <stop offset="56%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>

        {/* Subtle metallic brushed radial sheen */}
        <linearGradient id={id('brushed-sheen')} x1="10%" y1="85%" x2="90%" y2="15%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="48%" stopColor="#ffffff" stopOpacity={isDark ? 0.045 : 0.12} />
          <stop offset="52%" stopColor="#ffffff" stopOpacity={isDark ? 0.015 : 0.04} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Outer deep cast housing shadow */}
      <circle
        cx="240"
        cy="243"
        r="202"
        fill="none"
        stroke={isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(15, 23, 42, 0.14)'}
        strokeWidth="8"
      />

      {/* Base OLED dial face */}
      <circle cx="240" cy="240" r="196" fill={`url(#${id('oled-face')})`} />

      {/* Precision concentric micro-lathe texture rings (recessed watch/OEM dial craft) */}
      {MICRO_GROOVE_RADII.map((r, idx) => (
        <circle
          key={r}
          cx="240"
          cy="240"
          r={r}
          fill="none"
          stroke={isDark ? '#c6d6ec' : '#334155'}
          strokeWidth={idx % 2 === 0 ? 0.65 : 0.4}
          opacity={isDark ? (idx % 2 === 0 ? 0.048 : 0.026) : 0.055}
        />
      ))}
      {/* Diagonal optical brushed sheen across substrate (pre-clipped disc, no clipPath) */}
      <circle cx="240" cy="240" r="188" fill={`url(#${id('brushed-sheen')})`} />

      {/* Deep ambient occlusion shadow around recessed well wall */}
      <circle cx="240" cy="240" r="191" fill={`url(#${id('recess-ao')})`} />

      {/* Central recessed telemetry dish inside the active ring */}
      <circle cx="240" cy="240" r="95" fill={`url(#${id('center-dish')})`} />
      <circle
        cx="240"
        cy="240"
        r="95"
        fill="none"
        stroke={isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.2)'}
        strokeWidth="1"
      />
      <circle
        cx="240"
        cy="240"
        r="110"
        fill="none"
        stroke={isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.14)'}
        strokeWidth="0.9"
      />

      {/* Multi-layer machined gunmetal / titanium bezel */}
      <circle
        cx="240"
        cy="240"
        r="199.5"
        fill="none"
        stroke={`url(#${id('bezel-outer')})`}
        strokeWidth="3.2"
      />
      <circle
        cx="240"
        cy="240"
        r="195.2"
        fill="none"
        stroke={`url(#${id('bezel-main')})`}
        strokeWidth="5.6"
      />
      {/* Fine brushed metallic highlight groove along middle of bezel */}
      <circle
        cx="240"
        cy="240"
        r="195.2"
        fill="none"
        stroke={isDark ? 'rgba(226, 238, 255, 0.16)' : 'rgba(255, 255, 255, 0.55)'}
        strokeWidth="0.8"
        strokeDasharray="96 140 60 220"
      />
      {/* Inner chamfer lip catching dial illumination */}
      <circle
        cx="240"
        cy="240"
        r="191.4"
        fill="none"
        stroke={`url(#${id('bezel-inner-lip')})`}
        strokeWidth="1.8"
      />
      {/* Deep dark seam separating bezel lip from recessed dial wall */}
      <circle
        cx="240"
        cy="240"
        r="189.6"
        fill="none"
        stroke={isDark ? 'rgba(2, 4, 8, 0.92)' : 'rgba(15, 23, 42, 0.24)'}
        strokeWidth="1.8"
      />
    </g>
  );
});

/**
 * Anti-reflective sapphire crystal glass specular dome rendered OVER ticks/needles
 * so needles sit genuinely beneath the glass without reducing digit readability.
 */
export const DualDialSapphireGlass = memo(function DualDialSapphireGlass({
  uid,
  side,
  isDark,
}: DualDialChromeProps) {
  const id = (name: string) => `${uid}-${side}-${name}`;

  return (
    <g pointerEvents="none" aria-hidden="true">
      {/* Curved upper-left AR sapphire dome highlight (pre-clipped to the glass circle, no clipPath) */}
      <path
        d="M 369.7 101.1 L 368.6 109.8 L 366.4 118.6 L 363.1 127.4 L 358.6 136.3 L 353.1 145.1 L 346.5 153.8 L 338.9 162.3 L 330.3 170.6 L 320.9 178.5 L 310.6 186.1 L 299.6 193.3 L 287.9 200.0 L 275.6 206.2 L 262.8 211.8 L 249.7 216.9 L 236.2 221.3 L 222.5 225.0 L 208.7 228.1 L 194.8 230.4 L 181.1 232.0 L 167.5 232.8 L 154.2 232.9 L 141.2 232.3 L 128.8 230.9 L 116.8 228.7 L 105.6 225.9 L 95.0 222.3 L 85.2 218.1 L 76.3 213.2 L 68.3 207.8 L 61.3 201.7 L 55.4 195.1 Z"
        fill={`url(#${id('sapphire-glare')})`}
      />
      {/* Whisper-thin sapphire optical edge refraction along upper arc */}
      <path
        d="M 96 116 A 188 188 0 0 1 384 116"
        fill="none"
        stroke={isDark ? 'rgba(186, 230, 253, 0.14)' : 'rgba(255, 255, 255, 0.65)'}
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </g>
  );
});
