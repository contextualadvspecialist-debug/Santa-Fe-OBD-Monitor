import type { CSSProperties } from 'react';
import type { IconStyleId, NavTabId } from '../../types/dashboard';

interface AutomotiveNavIconProps {
  tab: NavTabId;
  styleVariant: IconStyleId;
  isActive?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * Hand-crafted 28x28 automotive instrument cluster icons tailored for the
 * Hyundai Santa Fe III 9" (1280x720) head unit across 4 distinct visual styles:
 * - oem-duotone: Bold 2.1px OEM contour + subtle translucent duotone fill
 * - cockpit-badge: Clean semi-filled glyph designed to sit inside a 36x36 badge tile
 * - micro-hud: Dual-weight technical instrument drawing (2.1px shell + 1.25px internals)
 * - solid-antiglare: Heavy solid silhouette with high-contrast cutouts for bright sun
 */
export function AutomotiveNavIcon({
  tab,
  styleVariant,
  isActive = false,
  className = 'h-8 w-8',
  style,
}: AutomotiveNavIconProps) {
  const isSolid = styleVariant === 'solid-antiglare';
  const isHud = styleVariant === 'micro-hud';
  const isDuotone = styleVariant === 'oem-duotone';
  const isBadge = styleVariant === 'cockpit-badge';

  const outerStroke = isHud ? 2.15 : isBadge ? 2.0 : 2.15;
  const innerStroke = isHud ? 1.25 : 1.75;
  const fillOpacity = isSolid
    ? 1
    : isDuotone
      ? isActive
        ? 0.24
        : 0.11
      : isBadge
        ? isActive
          ? 0.28
          : 0.14
        : 0;

  const lineJoin: 'round' | 'miter' = isHud ? 'miter' : 'round';
  const lineCap: 'round' | 'square' = isHud ? 'square' : 'round';

  const commonProps = {
    viewBox: '0 0 28 28',
    fill: 'none',
    className,
    style,
    'aria-hidden': true as const,
  };

  // Cutout color for solid-antiglare internal details (matches card/sidebar background)
  const cutoutStroke = isActive ? 'var(--accent-soft)' : 'var(--bg-sidebar)';

  switch (tab) {
    /* 1. ДАШБОРД — Automotive Speedometer / Instrument Cluster */
    case 'custom':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <path
              d="M14 3.5C7.92 3.5 3 8.42 3 14.5c0 3.04 1.23 5.8 3.22 7.8a1.5 1.5 0 0 0 1.06.45h13.44a1.5 1.5 0 0 0 1.06-.45A10.96 10.96 0 0 0 25 14.5C25 8.42 20.08 3.5 14 3.5Z"
              fill="currentColor"
            />
            <path
              d="M7.5 14.5a6.5 6.5 0 0 1 13 0"
              stroke={cutoutStroke}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <path
              d="M14 15.5l4.2-4.6"
              stroke={cutoutStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <circle cx="14" cy="15.5" r="2.2" fill={cutoutStroke} />
            <rect x="9.5" y="19.3" width="9" height="1.8" rx="0.9" fill={cutoutStroke} />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          {fillOpacity > 0 && (
            <path
              d="M6.4 21.5a10 10 0 1 1 15.2 0H6.4Z"
              fill="currentColor"
              fillOpacity={fillOpacity}
            />
          )}
          <path
            d="M6.2 21.3a10.2 10.2 0 1 1 15.6 0"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
            strokeLinejoin={lineJoin}
          />
          {isHud && (
            <>
              <path d="M14 5.2v2.1" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M7.4 8.4l1.5 1.5" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M20.6 8.4l-1.5 1.5" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M4.8 14.5h2.1" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M23.2 14.5h-2.1" stroke="currentColor" strokeWidth={innerStroke} />
            </>
          )}
          <path
            d="M14 15.4l4.6-4.8"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap="round"
          />
          <circle cx="14" cy="15.4" r="2" fill="currentColor" />
          <path
            d="M9.5 21.3h9"
            stroke="currentColor"
            strokeWidth={innerStroke}
            strokeLinecap="round"
          />
        </svg>
      );

    /* 2. ГЛАВНАЯ — Custom Modular Cockpit Widgets */
    case 'home':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <rect x="3.5" y="4" width="12.5" height="9" rx="2.5" fill="currentColor" />
            <rect x="18" y="4" width="6.5" height="9" rx="2.2" fill="currentColor" />
            <rect x="3.5" y="15" width="7.5" height="9" rx="2.2" fill="currentColor" />
            <rect x="13" y="15" width="11.5" height="9" rx="2.5" fill="currentColor" />
            <path d="M6.5 9.5h6.5" stroke={cutoutStroke} strokeWidth="2" strokeLinecap="round" />
            <path d="M16 19.5h5.5" stroke={cutoutStroke} strokeWidth="2" strokeLinecap="round" />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          <rect
            x="4"
            y="4.5"
            width="11.5"
            height="8.5"
            rx={isHud ? '1.2' : '2.4'}
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <rect
            x="18"
            y="4.5"
            width="6"
            height="8.5"
            rx={isHud ? '1.2' : '2.2'}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <rect
            x="4"
            y="15.5"
            width="7"
            height="8"
            rx={isHud ? '1.2' : '2.2'}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <rect
            x="13.5"
            y="15.5"
            width="10.5"
            height="8"
            rx={isHud ? '1.2' : '2.4'}
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          {isHud && (
            <>
              <path d="M6.8 8.8h5.8" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M16.2 19.5h5.1" stroke="currentColor" strokeWidth={innerStroke} />
            </>
          )}
        </svg>
      );

    /* 3. ДВИГАТЕЛЬ — Authentic ISO / OEM Engine Block Silhouette (ДВС) */
    case 'engine':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <path
              d="M9.5 6.5h9a1.2 1.2 0 0 1 0 2.4h-3.3v1.6h3.2l1.8 1.9h1.8v-1.2a1.2 1.2 0 0 1 2.4 0v7.6a1.2 1.2 0 0 1-2.4 0v-1.2h-1.8l-1.9 2.4a1.5 1.5 0 0 1-1.17.56H10.7a1.5 1.5 0 0 1-1.2-.6L7.6 17.5H6v1.8a1.2 1.2 0 0 1-2.4 0v-6.6a1.2 1.2 0 0 1 2.4 0v1.8h1.5l1.6-2h3.7V8.9H9.5a1.2 1.2 0 0 1 0-2.4Z"
              fill="currentColor"
            />
            <path
              d="M11.4 14.2v3.2M14.3 14.2v3.2M17.2 14.2v3.2"
              stroke={cutoutStroke}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          {/* Top valve cover cap */}
          <path
            d="M10 7h8M14 7v3.2"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
          />
          {/* Left pulley / fan stem */}
          <path
            d="M4.2 12.2v6.6M4.2 15.5h3"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
          />
          {/* Main engine block contour */}
          <path
            d="M7.2 12.2l1.8-2h9.2l1.9 2.1h1.7v6.2h-1.8l-2.1 2.5h-7.5l-2-2.5H7.2v-6.3Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinejoin={lineJoin}
          />
          {/* Right flywheel / output shaft */}
          <path
            d="M24 11.4v8.2M21.8 15.5H24"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
          />
          {isHud && (
            <path
              d="M11 13.6v4.2M14 13.6v4.2M17 13.6v4.2"
              stroke="currentColor"
              strokeWidth={innerStroke}
            />
          )}
        </svg>
      );

    /* 4. АКПП — Automatic Transmission Gear & Selector Gate */
    case 'transmission':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            {/* Bold outer transmission housing */}
            <rect x="4" y="4" width="20" height="20" rx="4.5" fill="currentColor" />
            {/* Cutout stepped P-R-N-D shifter gate */}
            <path
              d="M9.5 8.5v11M18.5 8.5v6.5M9.5 14h9"
              stroke={cutoutStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="9.5" cy="8.5" r="2.1" fill={cutoutStroke} />
            <circle cx="18.5" cy="15.5" r="2.3" fill={cutoutStroke} />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          <rect
            x="4.2"
            y="4.2"
            width="19.6"
            height="19.6"
            rx={isHud ? '2' : '4.5'}
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          {/* Stepped automatic gate path */}
          <path
            d="M9.6 9.5v9.2M18.4 9.5v5.6M9.6 14h8.8"
            stroke="currentColor"
            strokeWidth={isHud ? innerStroke + 0.45 : outerStroke}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="9.6" cy="9.2" r="2.0" fill="currentColor" />
          <circle cx="18.4" cy="16.4" r="2.2" fill="currentColor" />
          {isHud && (
            <>
              <path d="M13.2 8.2h2.2" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M13.2 19.8h2.2" stroke="currentColor" strokeWidth={innerStroke} />
            </>
          )}
        </svg>
      );

    /* 5. МОТОЧАСЫ — Oil Canister + Drop (Resource / Engine Hours) */
    case 'hours':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            {/* Oil canister solid body */}
            <path
              d="M9.2 9.5h7.6v2.1h1.5l5.1-1.9a1.1 1.1 0 0 1 1.4 1.45l-3.6 7.8a2.2 2.2 0 0 1-2 1.25H8.5a2.1 2.1 0 0 1-2.1-2.1v-3.5L3.3 13a1.2 1.2 0 0 1-.5-1.62l.7-1.22a1.2 1.2 0 0 1 1.62-.44l2.7 1.56v-.18h1.4V9.5Z"
              fill="currentColor"
            />
            <path d="M10.5 7.4h5" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
            {/* Oil drop */}
            <path
              d="M24.3 14.8c0 0 1.9 2.3 1.9 3.6a1.9 1.9 0 1 1-3.8 0c0-1.3 1.9-3.6 1.9-3.6Z"
              fill="currentColor"
            />
            {/* Cutout clock/resource bar */}
            <path d="M10.2 15.6h6.4" stroke={cutoutStroke} strokeWidth="2" strokeLinecap="round" />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          {/* Top filler cap */}
          <path
            d="M10 8h5.6M12.8 8v3"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
          />
          {/* Left handle */}
          <path
            d="M7.2 12.6L4 11l-1 2.3 4.2 2.2"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
            strokeLinejoin={lineJoin}
          />
          {/* Canister + spout */}
          <path
            d="M7.2 11.2h9.8l5.8-1.8-3.6 9.8a1.6 1.6 0 0 1-1.5 1H8.4a1.2 1.2 0 0 1-1.2-1.2v-7.8Z"
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinejoin={lineJoin}
          />
          {/* Oil drop */}
          <path
            d="M24.2 14.3c0 0 1.8 2.2 1.8 3.5a1.8 1.8 0 1 1-3.6 0c0-1.3 1.8-3.5 1.8-3.5Z"
            fill="currentColor"
          />
          {isHud && (
            <path d="M10.2 15.8h6.2" stroke="currentColor" strokeWidth={innerStroke} />
          )}
        </svg>
      );

    /* 6. АКБ — Automotive 12V Battery with - / + Terminals */
    case 'battery':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <rect x="6.5" y="5" width="4.2" height="3.2" rx="1" fill="currentColor" />
            <rect x="17.3" y="5" width="4.2" height="3.2" rx="1" fill="currentColor" />
            <rect x="3.5" y="7.8" width="21" height="15.2" rx="3" fill="currentColor" />
            {/* High-contrast - and + cutouts */}
            <path d="M7.2 15.4h4.4" stroke={cutoutStroke} strokeWidth="2.3" strokeLinecap="round" />
            <path
              d="M16.4 15.4h4.4M18.6 13.2v4.4"
              stroke={cutoutStroke}
              strokeWidth="2.3"
              strokeLinecap="round"
            />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          {/* Battery terminals */}
          <path
            d="M7.5 8.2V6.2h3.2v2M17.3 8.2V6.2h3.2v2"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
            strokeLinejoin={lineJoin}
          />
          {/* Battery housing */}
          <rect
            x="4"
            y="8.4"
            width="20"
            height="14.4"
            rx={isHud ? '1.5' : '2.8'}
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          {/* - and + poles */}
          <path
            d="M7.4 15.6h4.2"
            stroke="currentColor"
            strokeWidth={innerStroke + 0.35}
            strokeLinecap="round"
          />
          <path
            d="M16.4 15.6h4.2M18.5 13.5v4.2"
            stroke="currentColor"
            strokeWidth={innerStroke + 0.35}
            strokeLinecap="round"
          />
          {isHud && (
            <path d="M4.6 11.4h18.8" stroke="currentColor" strokeWidth={innerStroke} />
          )}
        </svg>
      );

    /* 7. ГРАФИКИ — Telemetry Pulse Waveform inside a Chart Panel */
    case 'charts':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <rect x="3.5" y="4.5" width="21" height="19" rx="4" fill="currentColor" />
            <path
              d="M6.4 15.2h3.8l2-4.6 3 8.6 2.2-5.4 1.6 1.4h2.6"
              stroke={cutoutStroke}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          <rect
            x="3.8"
            y="4.8"
            width="20.4"
            height="18.4"
            rx={isHud ? '2' : '4'}
            fill="currentColor"
            fillOpacity={fillOpacity}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <path
            d="M6.6 15.2h3.6l2-4.6 3 8.6 2.2-5.4 1.6 1.4h2.4"
            stroke="currentColor"
            strokeWidth={isHud ? innerStroke + 0.45 : outerStroke}
            strokeLinecap={lineCap}
            strokeLinejoin={lineJoin}
          />
          {isHud && (
            <>
              <path d="M7 8.4h5.2" stroke="currentColor" strokeWidth={innerStroke} />
              <path d="M7 20.4h14" stroke="currentColor" strokeWidth={innerStroke} />
            </>
          )}
        </svg>
      );

    /* 8. ТОПЛИВО — Fuel Droplet with Mixture Arc */
    case 'fuel':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <path
              d="M14 3.2c3.9 4.8 8 9.4 8 14a8 8 0 1 1-16 0c0-4.6 4.1-9.2 8-14Z"
              fill="currentColor"
            />
            <path
              d="M10.6 17.6a3.6 3.6 0 0 0 3.4 3.4"
              stroke={cutoutStroke}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          {fillOpacity > 0 && (
            <path
              d="M14 3.2c3.9 4.8 8 9.4 8 14a8 8 0 1 1-16 0c0-4.6 4.1-9.2 8-14Z"
              fill="currentColor"
              fillOpacity={fillOpacity}
            />
          )}
          <path
            d="M14 3.2c3.9 4.8 8 9.4 8 14a8 8 0 1 1-16 0c0-4.6 4.1-9.2 8-14Z"
            stroke="currentColor"
            strokeWidth={outerStroke}
            strokeLinecap={lineCap}
            strokeLinejoin={lineJoin}
          />
          <path
            d="M10.4 17.4a3.8 3.8 0 0 0 3.6 3.6"
            stroke="currentColor"
            strokeWidth={innerStroke}
            strokeLinecap="round"
          />
          {isHud && (
            <path d="M14 8.4v2.4" stroke="currentColor" strokeWidth={innerStroke} />
          )}
        </svg>
      );

    /* 9. НАСТРОЙКИ — Precision Cockpit Sliders */
    case 'settings':
      if (isSolid) {
        return (
          <svg {...commonProps}>
            <rect x="4" y="6.8" width="20" height="2.6" rx="1.3" fill="currentColor" />
            <rect x="4" y="12.7" width="20" height="2.6" rx="1.3" fill="currentColor" />
            <rect x="4" y="18.6" width="20" height="2.6" rx="1.3" fill="currentColor" />
            <circle cx="10.5" cy="8.1" r="3.1" fill="currentColor" stroke={cutoutStroke} strokeWidth="1.4" />
            <circle cx="18" cy="14" r="3.1" fill="currentColor" stroke={cutoutStroke} strokeWidth="1.4" />
            <circle cx="12" cy="19.9" r="3.1" fill="currentColor" stroke={cutoutStroke} strokeWidth="1.4" />
          </svg>
        );
      }
      return (
        <svg {...commonProps}>
          <path
            d="M4.5 8.2h19M4.5 14h19M4.5 19.8h19"
            stroke="currentColor"
            strokeWidth={isHud ? innerStroke + 0.3 : outerStroke}
            strokeLinecap={lineCap}
          />
          <circle
            cx="10.2"
            cy="8.2"
            r="2.4"
            fill={isDuotone || isBadge ? 'var(--bg-sidebar)' : 'currentColor'}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <circle
            cx="17.8"
            cy="14"
            r="2.4"
            fill={isDuotone || isBadge ? 'var(--bg-sidebar)' : 'currentColor'}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
          <circle
            cx="11.8"
            cy="19.8"
            r="2.4"
            fill={isDuotone || isBadge ? 'var(--bg-sidebar)' : 'currentColor'}
            stroke="currentColor"
            strokeWidth={outerStroke}
          />
        </svg>
      );
  }
}
