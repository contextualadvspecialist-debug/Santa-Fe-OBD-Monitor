import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ClipboardList, Download, RotateCw, Upload, X } from 'lucide-react';

interface IntervalControlCardProps {
  limitHours: number;
  journalCount: number;
  ioNotice: string | null;
  isDark: boolean;
  onAdjustHours: (delta: number) => void;
  onResetOilChange: () => void;
  onOpenJournal: () => void;
  onExport: () => void;
  onImportFile: (file: File | undefined) => void;
}

const DELTAS = [-5, -1, 1, 5];
const RESET_CONFIRM_SECONDS = 5;

export function IntervalControlCard({
  limitHours,
  journalCount,
  ioNotice,
  isDark,
  onAdjustHours,
  onResetOilChange,
  onOpenJournal,
  onExport,
  onImportFile,
}: IntervalControlCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resetButtonRef = useRef<HTMLButtonElement>(null);
  const cancelResetButtonRef = useRef<HTMLButtonElement>(null);
  const resetWasOpenRef = useRef(false);
  const [resetSeq, setResetSeq] = useState(0);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetSeconds, setResetSeconds] = useState(RESET_CONFIRM_SECONDS);

  useEffect(() => {
    if (!resetDialogOpen) {
      if (resetWasOpenRef.current) {
        resetWasOpenRef.current = false;
        resetButtonRef.current?.focus();
      }
      return;
    }
    resetWasOpenRef.current = true;
    const deadline = Date.now() + RESET_CONFIRM_SECONDS * 1000;
    setResetSeconds(RESET_CONFIRM_SECONDS);
    cancelResetButtonRef.current?.focus();

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setResetSeconds(remaining);
      if (remaining <= 0) {
        setResetDialogOpen(false);
      }
    };
    const timerId = window.setInterval(tick, 200);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setResetDialogOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearInterval(timerId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [resetDialogOpen]);

  const handleRequestReset = () => {
    setResetDialogOpen(true);
  };

  const handleConfirmReset = () => {
    setResetDialogOpen(false);
    setResetSeq((prev) => prev + 1);
    onResetOilChange();
  };

  const handleCancelReset = () => {
    setResetDialogOpen(false);
  };

  return (
    <section
      className="eh-m3-card eh-enter-2 shrink-0"
      data-testid="interval-control-card"
      data-eh-theme={isDark ? 'dark' : 'light'}
    >
      <header className="eh-m3-header">
        <div className="eh-m3-title-wrap">
          <span className="eh-m3-icon-badge" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12.2 3.2l.8 1.8a7.4 7.4 0 0 1 2 .8l1.8-.7 1.6 1.6-.7 1.8c.3.6.6 1.3.8 2l1.8.8v2.2l-1.8.8" />
              <path d="M12.2 3.2h-2.4l-.8 1.8a7.4 7.4 0 0 0-2 .8l-1.8-.7-1.6 1.6.7 1.8a7.4 7.4 0 0 0-.8 2l-1.8.8v2.4l1.8.8c.2.7.5 1.4.8 2l-.7 1.8 1.6 1.6 1.8-.7c.6.3 1.3.6 2 .8l.8 1.8h1.5" />
              <circle cx="11" cy="12" r="2.7" />
              <circle cx="17.2" cy="17.2" r="4.2" className="eh-m3-clock-mask" />
              <path d="M17.2 15.1v2.2l1.5 1" />
            </svg>
          </span>
          <h2 className="eh-m3-title">УПРАВЛЕНИЕ ИНТЕРВАЛОМ</h2>
        </div>

        <button
          type="button"
          onClick={onOpenJournal}
          data-testid="open-oil-journal-btn"
          aria-label={`Открыть журнал замен масла, записей: ${journalCount}`}
          className="eh-m3-journal"
        >
          <ClipboardList className="eh-m3-journal-icon" strokeWidth={2} aria-hidden="true" />
          <span>Журнал</span>
          <span className="eh-m3-count font-telemetry tabular-nums">{journalCount}</span>
        </button>
      </header>

      <div className="eh-m3-body">
        <div className="eh-m3-meta-row">
          <span className="eh-m3-meta-label">Ручная корректировка счётчика</span>
          <span data-testid="interval-limit-note" className="eh-m3-limit-chip">
            <span className="eh-m3-limit-dot" aria-hidden="true" />
            Лимит{' '}
            <span className="eh-m3-limit-val font-telemetry tabular-nums">{limitHours} ч</span>
            {' '}· в настройках
          </span>
        </div>

        <div
          className="eh-m3-step-group"
          role="group"
          aria-label="Ручная корректировка счётчика моточасов"
        >
          {DELTAS.map((delta) => (
            <button
              key={delta}
              type="button"
              onClick={() => onAdjustHours(delta)}
              className="eh-m3-step-btn font-telemetry tabular-nums"
            >
              {delta > 0 ? `+${delta} ч` : `−${Math.abs(delta)} ч`}
            </button>
          ))}
        </div>

        <div className="eh-m3-actions">
          <div className="eh-m3-reset-slot">
            {resetDialogOpen ? (
              <div
                className="eh-m3-confirm-group"
                role="group"
                aria-label="Подтверждение сброса счётчика замены масла"
              >
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  aria-label="Подтвердить сброс счётчика замены масла"
                  className="eh-m3-confirm-btn"
                >
                  <Check className="eh-m3-btn-icon" strokeWidth={2.1} aria-hidden="true" />
                  <span>Подтвердить ({resetSeconds}с)</span>
                </button>
                <button
                  ref={cancelResetButtonRef}
                  type="button"
                  onClick={handleCancelReset}
                  className="eh-m3-cancel-btn"
                >
                  <X className="eh-m3-btn-icon" strokeWidth={2} aria-hidden="true" />
                  <span>Отмена</span>
                </button>
              </div>
            ) : (
              <button
                ref={resetButtonRef}
                type="button"
                onClick={handleRequestReset}
                className="eh-m3-reset-btn"
              >
                <RotateCw
                  key={`reset-icon-${resetSeq}`}
                  className={`eh-m3-btn-icon ${resetSeq > 0 ? 'eh-reset-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Замена масла · сброс</span>
              </button>
            )}
          </div>

          <div className="eh-m3-io-group">
            <button
              type="button"
              onClick={onExport}
              aria-label="Экспортировать данные моточасов в JSON"
              title="Экспорт JSON"
              className="eh-m3-icon-btn eh-m3-icon-btn--left"
            >
              <Download className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Импортировать данные моточасов из JSON"
              title="Импорт JSON"
              className="eh-m3-icon-btn eh-m3-icon-btn--right"
            >
              <Upload className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>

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
          <p className="eh-m3-notice" role="status">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>{ioNotice}</span>
          </p>
        )}
      </div>
    </section>
  );
}
