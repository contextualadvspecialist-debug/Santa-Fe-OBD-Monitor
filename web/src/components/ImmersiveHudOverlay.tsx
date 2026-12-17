import { memo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { NavTabId } from '../types/dashboard';
import type { SystemAlert } from '../utils/telemetry';
import { NAV_TAB_LABELS, NAV_TAB_ORDER } from '../utils/screenGestures';

interface ImmersiveHudOverlayProps {
  chromeHidden: boolean;
  activeTab: NavTabId;
  swipeHudVisible: boolean;
  alerts: SystemAlert[];
  onSelectAlertTab: (tab: NavTabId) => void;
}

export const ImmersiveHudOverlay = memo(function ImmersiveHudOverlay({
  chromeHidden,
  activeTab,
  swipeHudVisible,
  alerts,
  onSelectAlertTab,
}: ImmersiveHudOverlayProps) {
  const primaryAlert = chromeHidden && alerts.length > 0 ? alerts[0] : null;
  const extraAlertsCount = alerts.length > 1 ? alerts.length - 1 : 0;

  return (
    <>
      {primaryAlert && (
        <div className="pointer-events-none absolute top-3 right-4 z-30">
          <button
            type="button"
            data-testid="immersive-alert-capsule"
            data-alert-severity={primaryAlert.severity}
            data-no-immersive-toggle="true"
            onClick={() => onSelectAlertTab(primaryAlert.tab)}
            aria-label={`Тревога: ${primaryAlert.detail}. Перейти к разделу`}
            className="pointer-events-auto inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3.5 text-xs font-bold tracking-[0.01em] whitespace-nowrap shadow-lg transition-all duration-150 hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            style={
              primaryAlert.severity === 'critical'
                ? {
                    borderColor: 'var(--status-crit-badge-border)',
                    backgroundColor: 'var(--status-crit-badge-bg)',
                    color: 'var(--status-crit-badge-text)',
                    boxShadow:
                      '0 4px 18px rgba(0, 0, 0, 0.45), 0 0 14px color-mix(in srgb, var(--status-crit) 28%, transparent)',
                  }
                : {
                    borderColor: 'var(--status-warn-badge-border)',
                    backgroundColor: 'var(--status-warn-badge-bg)',
                    color: 'var(--status-warn-badge-text)',
                    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.42)',
                  }
            }
          >
            <span
              className="relative flex h-2 w-2 shrink-0 items-center justify-center"
              aria-hidden="true"
            >
              {primaryAlert.severity === 'critical' && (
                <span
                  className="absolute -inset-[3px] rounded-full opacity-30"
                  style={{ backgroundColor: 'var(--status-crit)' }}
                />
              )}
              <span
                className="relative h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    primaryAlert.severity === 'critical'
                      ? 'var(--status-crit)'
                      : 'var(--status-warn)',
                }}
              />
            </span>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-telemetry tabular-nums">{primaryAlert.shortLabel}</span>
            {extraAlertsCount > 0 && (
              <span className="font-telemetry tabular-nums rounded-full bg-black/20 px-1.5 py-0.5 text-[10px] leading-none">
                +{extraAlertsCount}
              </span>
            )}
          </button>
        </div>
      )}

      {swipeHudVisible && (
        <div
          data-testid="swipe-hud-indicator"
          aria-live="polite"
          className="pointer-events-none absolute bottom-3.5 left-1/2 z-30 -translate-x-1/2"
        >
          <div
            className="flex items-center gap-3 rounded-full border px-4 py-1.5 shadow-lg"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'color-mix(in srgb, var(--bg-card) 92%, transparent)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            }}
          >
            <span className="text-[11px] font-bold tracking-[0.1em] text-[var(--text-primary)] uppercase whitespace-nowrap">
              {NAV_TAB_LABELS[activeTab]}
            </span>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {NAV_TAB_ORDER.map((tabId) => {
                const isActive = tabId === activeTab;
                return (
                  <span
                    key={tabId}
                    className="rounded-full transition-all duration-150"
                    style={{
                      width: isActive ? 8 : 6,
                      height: isActive ? 8 : 6,
                      backgroundColor: isActive
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                      boxShadow: isActive ? '0 0 8px var(--accent)' : undefined,
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
