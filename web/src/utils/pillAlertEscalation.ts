import type { NavTabId } from '../types/dashboard';
import { NAV_TAB_LABELS, NAV_TAB_ORDER } from './screenGestures';
import type { SystemAlert } from './telemetry';

export type PillAlertLevel = 'warn' | 'crit';
export type PillAlertId = 'coolant' | 'atf' | 'oil' | 'battery' | 'fuel';

export interface PillAlertSelection {
  id: PillAlertId;
  level: PillAlertLevel;
  label: string;
  targetTab: NavTabId;
  tabCaption: string;
}

const TELEMETRY_ALERT_ORDER: readonly PillAlertId[] = ['coolant', 'atf', 'oil', 'battery', 'fuel'];

export const PILL_ALERT_DEBOUNCE_MS = 2000;
export const PILL_CRIT_REPEAT_MS = 60_000;

export function isValidNavTabId(value: unknown): value is NavTabId {
  return typeof value === 'string' && (NAV_TAB_ORDER as readonly string[]).includes(value);
}

/**
 * Picks the single highest-priority live telemetry alert for the floating pill:
 * critical before warning, then coolant → ATF → oil → battery → fuel.
 * Oil-resource ("hours") reminders and non-live data are intentionally excluded.
 */
export function selectPriorityPillAlert(
  alerts: readonly SystemAlert[],
  isEcuLive: boolean,
): PillAlertSelection | null {
  if (!isEcuLive) return null;
  let best: SystemAlert | null = null;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const alert of alerts) {
    const orderIndex = TELEMETRY_ALERT_ORDER.indexOf(alert.id as PillAlertId);
    if (orderIndex < 0) continue;
    if (alert.severity !== 'warning' && alert.severity !== 'critical') continue;
    const levelRank = alert.severity === 'critical' ? 0 : 10;
    const rank = levelRank + orderIndex;
    if (rank < bestRank) {
      best = alert;
      bestRank = rank;
    }
  }
  if (!best) return null;
  return {
    id: best.id as PillAlertId,
    level: best.severity === 'critical' ? 'crit' : 'warn',
    label: best.shortLabel,
    targetTab: best.tab,
    tabCaption: NAV_TAB_LABELS[best.tab] ?? '',
  };
}

export interface PillAlertSoundInput {
  alert: PillAlertSelection | null;
  nowMs: number;
  escalationEnabled: boolean;
  soundEnabled: boolean;
  appVisible: boolean;
  activeTab: NavTabId;
}

export interface PillAlertSoundController {
  evaluate(input: PillAlertSoundInput): PillAlertLevel | null;
  acknowledge(): void;
  reset(): void;
}

/**
 * Antispam controller for the OEM alert chime:
 * - alert must persist continuously for >= 2 s before the first chime;
 * - a new alert source or warn→crit escalation chimes again (after its own debounce);
 * - warn chimes strictly once; crit repeats at most every 60 s while unacknowledged
 *   and not while the user is already looking at the problem tab (fuel alerts chime
 *   once per state change and never repeat);
 * - acknowledge() (pill tap / deep link) silences repeats until the alert changes.
 */
export function createPillAlertSoundController(): PillAlertSoundController {
  let activeKey: string | null = null;
  let activeSinceMs = 0;
  let acknowledgedKey: string | null = null;
  let lastChimedKey: string | null = null;
  let lastChimedAtMs = 0;

  const reset = (): void => {
    activeKey = null;
    activeSinceMs = 0;
    acknowledgedKey = null;
    lastChimedKey = null;
    lastChimedAtMs = 0;
  };

  return {
    evaluate(input: PillAlertSoundInput): PillAlertLevel | null {
      const { alert, nowMs } = input;
      if (!alert || !input.escalationEnabled) {
        reset();
        return null;
      }
      const key = `${alert.id}:${alert.level}`;
      if (key !== activeKey) {
        const isDowngrade = activeKey === `${alert.id}:crit` && alert.level === 'warn';
        activeKey = key;
        activeSinceMs = nowMs;
        if (isDowngrade) {
          // That is the same source easing off, not a new alert: keep the
          // acknowledgement and stay silent instead of chiming the softer level.
          lastChimedKey = key;
        } else {
          acknowledgedKey = null;
          lastChimedKey = null;
          lastChimedAtMs = 0;
        }
      }
      if (!input.soundEnabled) return null;
      if (nowMs - activeSinceMs < PILL_ALERT_DEBOUNCE_MS) return null;

      if (lastChimedKey !== key) {
        lastChimedKey = key;
        lastChimedAtMs = nowMs;
        return alert.level;
      }
      if (alert.level !== 'crit') return null;
      if (alert.id === 'fuel') return null;
      if (acknowledgedKey === key) return null;
      if (input.appVisible && input.activeTab === alert.targetTab) return null;
      if (nowMs - lastChimedAtMs >= PILL_CRIT_REPEAT_MS) {
        lastChimedAtMs = nowMs;
        return 'crit';
      }
      return null;
    },
    acknowledge(): void {
      if (activeKey !== null) {
        acknowledgedKey = activeKey;
      }
    },
    reset,
  };
}
