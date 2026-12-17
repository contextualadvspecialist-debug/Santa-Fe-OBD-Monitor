import type {
  DashboardSettings,
  EngineHoursState,
  TelemetryData,
} from '../../types/dashboard';
import type { LiveTelemetryStore } from '../../utils/liveTelemetryStore';
import { DashDualDials } from './DashDualDials';

interface FullscreenDashboardHostProps {
  telemetry: TelemetryData;
  liveTelemetryStore?: LiveTelemetryStore;
  engineHours: EngineHoursState;
  settings: DashboardSettings;
  resolvedTheme: 'dark' | 'light';
  ceremonyReady?: boolean;
}

export function FullscreenDashboardHost({
  telemetry,
  liveTelemetryStore,
  engineHours,
  settings,
  resolvedTheme,
  ceremonyReady = true,
}: FullscreenDashboardHostProps) {
  return (
    <div
      data-testid="fullscreen-dashboard-host"
      data-variant="dual-dials"
      className="relative flex min-h-full w-full flex-col overflow-y-auto bg-[var(--bg-shell)] text-[var(--text-primary)] md:h-full md:min-h-0 md:overflow-hidden"
    >
      <DashDualDials
        telemetry={telemetry}
        liveTelemetryStore={liveTelemetryStore}
        engineHours={engineHours}
        settings={settings}
        resolvedTheme={resolvedTheme}
        ceremonyReady={ceremonyReady}
      />
    </div>
  );
}
