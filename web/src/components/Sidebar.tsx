import { memo, type CSSProperties } from 'react';
import type { CardAlertLevel, IconStyleId, NavTabId } from '../types/dashboard';
import { AutomotiveNavIcon } from './ui/NavIcons';

interface NavItem {
  id: NavTabId;
  label: string;
  shortLabel: string;
}

const PRIMARY_ITEMS: NavItem[] = [
  { id: 'custom', label: 'Дашборд', shortLabel: 'Дашборд' },
  { id: 'home', label: 'Главная', shortLabel: 'Главная' },
  { id: 'engine', label: 'Двигатель', shortLabel: 'ДВС' },
  { id: 'transmission', label: 'АКПП', shortLabel: 'АКПП' },
  { id: 'hours', label: 'Моточасы', shortLabel: 'Часы' },
  { id: 'battery', label: 'АКБ', shortLabel: 'АКБ' },
  { id: 'dtc', label: 'Ошибки', shortLabel: 'DTC' },
];

const SETTINGS_ITEM: NavItem = {
  id: 'settings',
  label: 'Настройки',
  shortLabel: 'Опции',
};

interface SidebarProps {
  activeTab: NavTabId;
  onSelect: (tab: NavTabId) => void;
  dtcCount: number;
  iconStyle: IconStyleId;
  tabAlerts?: Partial<Record<NavTabId, CardAlertLevel>>;
}

function renderAlertDot(alertLevel: CardAlertLevel, className: string) {
  const isCrit = alertLevel === 'critical';
  const dotColor = isCrit ? 'var(--status-crit)' : 'var(--status-warn)';
  return (
    <span
      className={`pointer-events-none absolute flex h-2.5 w-2.5 items-center justify-center ${className}`}
      aria-label={isCrit ? 'Критическое предупреждение' : 'Предупреждение'}
    >
      {isCrit && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-ping rounded-full opacity-75"
          style={{ backgroundColor: dotColor }}
        />
      )}
      <span
        aria-hidden="true"
        className="relative h-2 w-2 rounded-full"
        style={{
          backgroundColor: dotColor,
          boxShadow: `0 0 6px ${dotColor}`,
        }}
      />
    </span>
  );
}

export const Sidebar = memo(function Sidebar({
  activeTab,
  onSelect,
  dtcCount,
  iconStyle,
  tabAlerts = {},
}: SidebarProps) {
  const isBadge = iconStyle === 'cockpit-badge';
  const isHud = iconStyle === 'micro-hud';
  const isSolid = iconStyle === 'solid-antiglare';

  const renderDesktopButton = (item: NavItem) => {
    const isActive = activeTab === item.id;
    const alertLevel = tabAlerts[item.id];
    const showDtcBadge = item.id === 'dtc' && dtcCount > 0;

    let buttonClass =
      'group relative flex w-full shrink-0 flex-col items-center justify-center text-center transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ';
    let buttonStyle: CSSProperties | undefined;

    if (isBadge) {
      buttonClass +=
        'gap-1 rounded-xl px-1.5 py-1.5 [@media(max-height:640px)]:gap-0.5 [@media(max-height:640px)]:py-1 ' +
        (isActive
          ? 'text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]');
    } else if (isHud) {
      buttonClass +=
        'gap-1.5 rounded-lg px-2 py-2 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-1.5 ' +
        (isActive
          ? 'text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]');
      if (isActive) {
        buttonStyle = {
          background:
            'linear-gradient(90deg, var(--accent-soft) 0%, transparent 100%)',
        };
      }
    } else if (isSolid) {
      buttonClass +=
        'gap-1.5 rounded-xl px-2 py-2 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-1.5 ' +
        (isActive
          ? 'border-[1.5px] text-[var(--text-primary)]'
          : 'border-[1.5px] border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]');
      if (isActive) {
        buttonStyle = {
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent-border)',
        };
      }
    } else {
      // oem-duotone
      buttonClass +=
        'gap-1.5 rounded-xl px-2 py-2 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-1.5 ' +
        (isActive
          ? 'border text-[var(--text-primary)]'
          : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]');
      if (isActive) {
        buttonStyle = {
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent-border)',
        };
      }
    }

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelect(item.id)}
        aria-current={isActive ? 'page' : undefined}
        data-tab={item.id}
        data-alert={alertLevel}
        className={buttonClass}
        style={buttonStyle}
      >
        {/* Micro-HUD vertical indicator bar on left edge */}
        {isHud && isActive && (
          <span
            aria-hidden="true"
            className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full"
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 0 10px var(--accent)',
            }}
          />
        )}

        {/* Icon slot — sculpted 40x40 badge for cockpit-badge, enlarged 32x32 vector otherwise */}
        {isBadge ? (
          <span
            className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-all duration-150 [@media(max-height:640px)]:h-8 [@media(max-height:640px)]:w-8 [@media(max-height:640px)]:rounded-lg ${
              isActive
                ? 'border-transparent'
                : 'border-[var(--border-divider)] bg-[var(--bg-card-recessed)] group-hover:border-[var(--border-subtle)]'
            }`}
            style={
              isActive
                ? {
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-on-solid)',
                    boxShadow:
                      '0 4px 14px color-mix(in srgb, var(--accent) 36%, transparent)',
                  }
                : undefined
            }
          >
            <AutomotiveNavIcon
              tab={item.id}
              styleVariant={iconStyle}
              isActive={isActive}
              className="h-[26px] w-[26px] transition-colors [@media(max-height:640px)]:h-5 [@media(max-height:640px)]:w-5"
            />
          </span>
        ) : (
          <AutomotiveNavIcon
            tab={item.id}
            styleVariant={iconStyle}
            isActive={isActive}
            className="h-8 w-8 transition-colors [@media(max-height:640px)]:h-6 [@media(max-height:640px)]:w-6"
            style={isActive ? { color: 'var(--accent)' } : undefined}
          />
        )}

        <span
          className={`text-[11px] leading-tight whitespace-nowrap [@media(max-height:640px)]:text-[10.5px] ${
            isActive
              ? 'font-bold text-[var(--text-primary)]'
              : 'font-semibold'
          }`}
        >
          {item.label}
        </span>

        {showDtcBadge && (
          <span
            className="font-telemetry tabular-nums absolute top-1 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
            style={{
              backgroundColor:
                alertLevel === 'critical'
                  ? 'var(--status-crit-badge-bg)'
                  : 'var(--status-warn-badge-bg)',
              color:
                alertLevel === 'critical'
                  ? 'var(--status-crit-badge-text)'
                  : 'var(--status-warn-badge-text)',
              border: `1px solid ${
                alertLevel === 'critical'
                  ? 'var(--status-crit-badge-border)'
                  : 'var(--status-warn-badge-border)'
              }`,
            }}
            aria-label={`Найдено ошибок: ${dtcCount}`}
          >
            {dtcCount}
          </span>
        )}

        {!showDtcBadge && alertLevel && renderAlertDot(alertLevel, 'top-1.5 right-2')}
      </button>
    );
  };

  return (
    <>
      {/* Desktop vertical navigation rail */}
      <aside
        aria-label="Разделы дашборда"
        data-icon-style={iconStyle}
        className="hidden min-h-0 w-[104px] shrink-0 flex-col justify-between overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2 py-2.5 transition-colors duration-150 [scrollbar-width:none] md:flex [&::-webkit-scrollbar]:hidden [@media(max-height:640px)]:py-1.5"
      >
        <nav className="flex flex-col gap-1 [@media(max-height:640px)]:gap-0.5">
          {PRIMARY_ITEMS.map(renderDesktopButton)}
        </nav>

        <div className="mt-2 shrink-0 border-t border-[var(--border-divider)] pt-2 [@media(max-height:640px)]:mt-1 [@media(max-height:640px)]:pt-1">
          {renderDesktopButton(SETTINGS_ITEM)}
        </div>
      </aside>

      {/* Mobile compact bottom navigation bar */}
      <nav
        aria-label="Мобильная навигация"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-0.5 overflow-x-auto border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-1.5 py-1.5 md:hidden"
      >
        {[...PRIMARY_ITEMS, SETTINGS_ITEM].map((item) => {
          const isActive = activeTab === item.id;
          const alertLevel = tabAlerts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              data-tab={item.id}
              data-alert={alertLevel}
              className={`relative flex min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                isActive ? '' : 'text-[var(--text-secondary)]'
              }`}
              style={
                isActive
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : undefined
              }
            >
              <AutomotiveNavIcon
                tab={item.id}
                styleVariant={iconStyle}
                isActive={isActive}
                className="h-6 w-6 shrink-0"
              />
              <span>{item.shortLabel}</span>
              {alertLevel && renderAlertDot(alertLevel, 'top-1 right-1')}
            </button>
          );
        })}
      </nav>
    </>
  );
});
