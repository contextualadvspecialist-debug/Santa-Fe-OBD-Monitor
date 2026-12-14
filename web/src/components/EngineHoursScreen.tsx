import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DashboardSettings,
  EngineHoursState,
  TelemetryData,
} from '../types/dashboard';
import { getOilResourceStats } from '../utils/telemetry';
import { IntervalControlCard } from './engine-hours/IntervalControlCard';
import { OilJournalModal } from './engine-hours/OilJournalModal';
import { OilResourceCard } from './engine-hours/OilResourceCard';
import { TripStatsGrid } from './engine-hours/TripStatsGrid';
import { useResolvedIsDark } from './engine-hours/useEngineHoursMotion';
import './engine-hours/engineHours.css';

interface EngineHoursScreenProps {
  telemetry: TelemetryData;
  engineHours: EngineHoursState;
  settings: DashboardSettings;
  onChangeLimit: (limit: 200 | 250 | 300) => void;
  onAdjustHours: (delta: number) => void;
  onResetOilChange: () => void;
  onImportState: (next: EngineHoursState) => void;
}

export function EngineHoursScreen({
  telemetry,
  engineHours,
  settings,
  onChangeLimit,
  onAdjustHours,
  onResetOilChange,
  onImportState,
}: EngineHoursScreenProps) {
  const [ioNotice, setIoNotice] = useState<string | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [journalOpen, setJournalOpen] = useState(false);
  const ioNoticeTimerRef = useRef<number | null>(null);

  const isDark = useResolvedIsDark(settings.themeMode);

  const showIoNotice = useCallback((message: string) => {
    if (ioNoticeTimerRef.current !== null) {
      window.clearTimeout(ioNoticeTimerRef.current);
    }
    setIoNotice(message);
    ioNoticeTimerRef.current = window.setTimeout(() => {
      setIoNotice(null);
      ioNoticeTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (ioNoticeTimerRef.current !== null) {
        window.clearTimeout(ioNoticeTimerRef.current);
        ioNoticeTimerRef.current = null;
      }
    };
  }, []);

  const stats = getOilResourceStats(
    engineHours.currentHours,
    engineHours.limitHours,
  );
  const pid = (code: string) => (settings.showPidCodes ? `(${code})` : '');

  const handleLimitChange = (limit: 200 | 250 | 300) => {
    if (limit !== engineHours.limitHours) {
      setPulseKey((prev) => prev + 1);
    }
    onChangeLimit(limit);
  };

  const handleReset = () => {
    setPulseKey((prev) => prev + 1);
    onResetOilChange();
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(engineHours, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `santafe-motohours-${engineHours.intervalStartDate}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showIoNotice('Резервная копия сохранена в JSON');
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as EngineHoursState;
        if (
          typeof parsed.currentHours !== 'number' ||
          !Array.isArray(parsed.journal)
        ) {
          showIoNotice('Неверный формат файла данных');
          return;
        }
        onImportState({
          currentHours: Math.max(0, parsed.currentHours),
          limitHours:
            parsed.limitHours === 200 || parsed.limitHours === 300
              ? parsed.limitHours
              : 250,
          intervalStartDate: parsed.intervalStartDate || engineHours.intervalStartDate,
          journal: parsed.journal,
          intervalDistanceKm:
            typeof parsed.intervalDistanceKm === 'number' &&
            Number.isFinite(parsed.intervalDistanceKm) &&
            parsed.intervalDistanceKm >= 0
              ? parsed.intervalDistanceKm
              : 0,
          intervalColdHours:
            typeof parsed.intervalColdHours === 'number' &&
            Number.isFinite(parsed.intervalColdHours) &&
            parsed.intervalColdHours >= 0
              ? parsed.intervalColdHours
              : 0,
          intervalIdleHours:
            typeof parsed.intervalIdleHours === 'number' &&
            Number.isFinite(parsed.intervalIdleHours) &&
            parsed.intervalIdleHours >= 0
              ? parsed.intervalIdleHours
              : 0,
          intervalRunningHours:
            typeof parsed.intervalRunningHours === 'number' &&
            Number.isFinite(parsed.intervalRunningHours) &&
            parsed.intervalRunningHours >= 0
              ? parsed.intervalRunningHours
              : 0,
        });
        setPulseKey((prev) => prev + 1);
        showIoNotice('Данные моточасов импортированы');
      } catch {
        showIoNotice('Не удалось прочитать JSON');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      data-testid="engine-hours-screen"
      className="grid h-full min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-2 [@media(max-height:640px)]:gap-2"
    >
      {/* Left column: Dedicated full-height Oil Resource card */}
      <div className="flex min-h-0 flex-col">
        <OilResourceCard
          currentHours={engineHours.currentHours}
          limitHours={engineHours.limitHours}
          remainingHours={stats.remainingHours}
          percentUsed={stats.percentUsed}
          status={stats.status}
          intervalStartDate={engineHours.intervalStartDate}
          isEngineRunning={telemetry.rpm > 0}
          pidSuffix={pid('011F')}
          isDark={isDark}
          glowEnabled={settings.rpmGlow}
          pulseKey={pulseKey}
        />
      </div>

      {/* Right column: Interval Controls + 2x2 Trip Telemetry Cards */}
      <div className="flex min-h-0 flex-col gap-3 [@media(max-height:640px)]:gap-2">
        <IntervalControlCard
          limitHours={engineHours.limitHours}
          journalCount={engineHours.journal.length}
          ioNotice={ioNotice}
          isDark={isDark}
          glowEnabled={settings.rpmGlow}
          onChangeLimit={handleLimitChange}
          onAdjustHours={onAdjustHours}
          onResetOilChange={handleReset}
          onOpenJournal={() => setJournalOpen(true)}
          onExport={handleExport}
          onImportFile={handleImportFile}
        />

        <TripStatsGrid
          telemetry={telemetry}
          currentHours={engineHours.currentHours}
          showPidCodes={settings.showPidCodes}
          isDark={isDark}
          glowEnabled={settings.rpmGlow}
        />
      </div>

      <OilJournalModal
        isOpen={journalOpen}
        journal={engineHours.journal}
        intervalStartDate={engineHours.intervalStartDate}
        isDark={isDark}
        onClose={() => setJournalOpen(false)}
      />
    </div>
  );
}
