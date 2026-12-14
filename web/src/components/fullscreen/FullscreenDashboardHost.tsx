import type {
  DashboardSettings,
  EngineHoursState,
  TelemetryData,
} from '../../types/dashboard';
import { DashDualDials } from './DashDualDials';

interface FullscreenDashboardHostProps {
  telemetry: TelemetryData;
  engineHours: EngineHoursState;
  settings: DashboardSettings;
  resolvedTheme: 'dark' | 'light';
}

export function FullscreenDashboardHost({
  telemetry,
  engineHours,
  settings,
  resolvedTheme,
}: FullscreenDashboardHostProps) {
  return (
    <div
      data-testid="fullscreen-dashboard-host"
      data-variant="dual-dials"
      className="relative flex min-h-full w-full flex-col overflow-y-auto bg-[var(--bg-shell)] text-[var(--text-primary)] md:h-full md:min-h-0 md:overflow-hidden"
    >
      <DashDualDials
        telemetry={telemetry}
        engineHours={engineHours}
        settings={settings}
        resolvedTheme={resolvedTheme}
      />
    </div>
  );
}
