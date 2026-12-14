import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardList, Download, RotateCw, Upload, X } from 'lucide-react';

interface IntervalControlCardProps {
  limitHours: 200 | 250 | 300;
  journalCount: number;
  ioNotice: string | null;
  isDark: boolean;
  glowEnabled: boolean;
  onChangeLimit: (limit: 200 | 250 | 300) => void;
  onAdjustHours: (delta: number) => void;
  onResetOilChange: () => void;
  onOpenJournal: () => void;
  onExport: () => void;
  onImportFile: (file: File | undefined) => void;
}

const LIMITS: Array<200 | 250 | 300> = [200, 250, 300];
const DELTAS = [-5, -1, 1, 5];

export function IntervalControlCard({
  limitHours,
  journalCount,
  ioNotice,
  isDark,
  glowEnabled,
  onChangeLimit,
  onAdjustHours,
  onResetOilChange,
  onOpenJournal,
  onExport,
  onImportFile,
}: IntervalControlCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [resetSeq, setResetSeq] = useState(0);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const activeIndex = Math.max(0, LIMITS.indexOf(limitHours));

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => setConfirmingReset(false), 5_000);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const handleRequestReset = () => {
    setConfirmingReset(true);
  };

  const handleConfirmReset = () => {
    setConfirmingReset(false);
    setResetSeq((prev) => prev + 1);
    onResetOilChange();
  };

  const handleCancelReset = () => {
    setConfirmingReset(false);
  };

  return (
    <section
      className="eh-card eh-enter-2 shrink-0"
      data-testid="interval-control-card"
    >
      {/* Header: Gear + Clock Vector Icon, Title & Journal Modal Trigger */}
      <header className="eh-card-header !py-1.5 [@media(max-height:640px)]:!py-1">
        <div className="flex min-w-0 items-center gap-2">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          >
            <path d="M12.2 3.2l.8 1.8a7.4 7.4 0 0 1 2 .8l1.8-.7 1.6 1.6-.7 1.8c.3.6.6 1.3.8 2l1.8.8v2.2l-1.8.8" />
            <path d="M12.2 3.2h-2.4l-.8 1.8a7.4 7.4 0 0 0-2 .8l-1.8-.7-1.6 1.6.7 1.8a7.4 7.4 0 0 0-.8 2l-1.8.8v2.4l1.8.8c.2.7.5 1.4.8 2l-.7 1.8 1.6 1.6 1.8-.7c.6.3 1.3.6 2 .8l.8 1.8h1.5" />
            <circle cx="11" cy="12" r="2.7" />
            <circle cx="17.2" cy="17.2" r="4.2" fill={isDark ? '#141c28' : '#f4f7fb'} />
            <path d="M17.2 15.1v2.2l1.5 1" />
          </svg>
          <h2 className="truncate text-[13px] font-semibold tracking-[0.06em] text-[var(--text-primary)]">
            УПРАВЛЕНИЕ ИНТЕРВАЛОМ
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenJournal}
          data-testid="open-oil-journal-btn"
          aria-label={`Открыть журнал замен масла, записей: ${journalCount}`}
          className="eh-meta-badge eh-meta-badge-btn min-h-[42px] shrink-0 cursor-pointer gap-1.5 px-3 [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          <ClipboardList
            className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
            strokeWidth={1.9}
            aria-hidden="true"
          />
          <span>
            Журнал ·{' '}
            <span className="font-telemetry tabular-nums">{journalCount}</span>
          </span>
        </button>
      </header>

      <div className="flex flex-col gap-2.5 px-4 pt-2.5 pb-3 [@media(max-height:640px)]:gap-1.5 [@media(max-height:640px)]:pt-1.5 [@media(max-height:640px)]:pb-2">
        {/* 1. Sleek Recessed Limit Selector */}
        <div>
          <p className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] [@media(max-height:640px)]:mb-1 [@media(max-height:640px)]:text-[11px]">
            Лимит замены масла (моточасы)
          </p>

          <div className="eh-seg-track">
            <div
              role="group"
              aria-label="Лимит замены масла"
              className="relative grid grid-cols-3"
            >
              {/* Smooth GPU-sliding Active Indicator */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{
                  transform: `translateX(${activeIndex * 100}%)`,
                }}
              >
                <div
                  className="eh-seg-thumb"
                  data-glow={glowEnabled ? 'true' : 'false'}
                  style={{
                    background: isDark ? 'var(--accent)' : undefined,
                  }}
                />
              </div>

              {LIMITS.map((limit) => {
                const isActive = limitHours === limit;
                return (
                  <button
                    key={limit}
                    type="button"
                    onClick={() => onChangeLimit(limit)}
                    aria-pressed={isActive}
                    className="font-telemetry tabular-nums relative z-10 flex min-h-[42px] cursor-pointer items-center justify-center rounded-[7px] text-[12.5px] font-semibold whitespace-nowrap transition-colors duration-150 [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                    style={{
                      color: isActive
                        ? 'var(--accent-on-solid)'
                        : isDark
                          ? '#8da0b8'
                          : '#475569',
                    }}
                  >
                    {limit} ч
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 2. Slim Tactile Manual Counter Adjustments */}
        <div>
          <p className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] [@media(max-height:640px)]:mb-1 [@media(max-height:640px)]:text-[11px]">
            Ручная корректировка счётчика
          </p>
          <div className="grid grid-cols-4 gap-2">
            {DELTAS.map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => onAdjustHours(delta)}
                className="eh-step-btn font-telemetry tabular-nums min-h-[44px] cursor-pointer text-[12.5px] font-semibold whitespace-nowrap [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                {delta > 0 ? `+ ${delta} ч` : `− ${Math.abs(delta)} ч`}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Streamlined Primary Reset Button (2-step guarded) + Slim Export/Import */}
        <div className="flex items-center gap-2 pt-0.5 [@media(max-height:640px)]:pt-0">
          {confirmingReset ? (
            <div
              role="group"
              aria-label="Подтверждение сброса замены масла"
              className="flex min-w-0 flex-1 items-center gap-1.5"
            >
              <button
                type="button"
                onClick={handleConfirmReset}
                aria-label="Подтвердить сброс счётчика замены масла"
                className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] font-semibold whitespace-nowrap transition-all duration-150 [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--status-crit)]"
                style={{
                  borderColor: 'var(--status-crit-badge-border)',
                  backgroundColor: 'var(--status-crit-badge-bg)',
                  color: 'var(--status-crit-badge-text)',
                }}
              >
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Подтвердить сброс</span>
              </button>
              <button
                type="button"
                onClick={handleCancelReset}
                aria-label="Отменить сброс замены масла"
                className="inline-flex min-h-[44px] w-auto shrink-0 cursor-pointer items-center justify-center gap-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-card-recessed)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--text-primary)] [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Отмена</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleRequestReset}
              className="eh-reset-btn min-h-[44px] flex-1 cursor-pointer px-3.5 text-[12.5px] font-semibold whitespace-nowrap [@media(max-height:640px)]:min-h-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <RotateCw
                key={`reset-icon-${resetSeq}`}
                className={`h-3.5 w-3.5 shrink-0 ${resetSeq > 0 ? 'eh-reset-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Замена масла (сброс)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExport}
            aria-label="Экспортировать данные моточасов в JSON"
            title="Экспорт JSON"
            className="eh-icon-btn h-[44px] w-[44px] shrink-0 cursor-pointer [@media(max-height:640px)]:h-[40px] [@media(max-height:640px)]:w-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Импортировать данные моточасов из JSON"
            title="Импорт JSON"
            className="eh-icon-btn h-[44px] w-[44px] shrink-0 cursor-pointer [@media(max-height:640px)]:h-[40px] [@media(max-height:640px)]:w-[40px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <Upload className="h-4 w-4" strokeWidth={1.75} />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="sr-only"
            onChange={(e) => {
              onImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {ioNotice && (
          <p
            className="text-xs font-medium text-[var(--accent-bright)]"
            role="status"
          >
            {ioNotice}
          </p>
        )}
      </div>
    </section>
  );
}
