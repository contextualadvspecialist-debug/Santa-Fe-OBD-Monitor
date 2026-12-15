import { useEffect } from 'react';
import { ClipboardList, X } from 'lucide-react';
import type { OilChangeRecord } from '../../types/dashboard';

interface OilJournalModalProps {
  isOpen: boolean;
  journal: OilChangeRecord[];
  intervalStartDate: string;
  isDark: boolean;
  onClose: () => void;
}

function OilCanGlyph() {
  return (
    <svg width="42" height="28" viewBox="0 0 88 58" fill="none" aria-hidden="true">
      <path
        d="M15 26H43L52 21L70 25L68 29L52 28L47 41H19L15 26Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M15 28H9C7.3 28 6 29.3 6 31V35C6 36.7 7.3 38 9 38H17"
        stroke="currentColor"
        strokeOpacity="0.82"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M25 26V21.5M20.5 21.5H29.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M20 34H45"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="4 4"
      />
      <path
        d="M74.5 32.5C74.5 32.5 79 38.4 79 41.3C79 43.8 77 45.8 74.5 45.8C72 45.8 70 43.8 70 41.3C70 38.4 74.5 32.5 74.5 32.5Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function OilJournalModal({
  isOpen,
  journal,
  intervalStartDate,
  isDark,
  onClose,
}: OilJournalModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      data-testid="oil-journal-backdrop"
      className="eh-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="oil-journal-title"
        data-testid="oil-journal-modal"
        data-eh-theme={isDark ? 'dark' : 'light'}
        className="eh-modal-dialog eh-journal-dialog flex min-h-0 flex-col"
      >
        <header className="eh-journal-header">
          <div className="eh-journal-title-wrap">
            <span className="eh-journal-icon-badge" aria-hidden="true">
              <ClipboardList strokeWidth={1.9} />
            </span>
            <h2 id="oil-journal-title" className="eh-journal-title">
              ЖУРНАЛ ЗАМЕН МАСЛА
            </h2>
            <span className="eh-journal-count font-telemetry tabular-nums">
              {journal.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть журнал замен масла"
            data-testid="oil-journal-close"
            className="eh-journal-close-btn"
          >
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        <div className="eh-journal-body">
          {journal.length === 0 ? (
            <div data-testid="oil-journal-empty" className="eh-journal-empty">
              <span className="eh-journal-empty-badge" aria-hidden="true">
                <OilCanGlyph />
              </span>
              <p className="eh-journal-empty-title">Записей о заменах пока нет</p>
              <p className="eh-journal-empty-text">
                Записи добавляются автоматически после подтверждения сброса
                в карточке управления интервалом.
              </p>
            </div>
          ) : (
            <ol data-testid="oil-journal-list" className="eh-journal-list">
              {journal.map((record, index) => {
                const entryNumber = journal.length - index;
                const pctRaw =
                  record.limitHours > 0
                    ? (record.hoursAtChange / record.limitHours) * 100
                    : 0;
                const pct = Math.max(0, pctRaw);
                const fillWidth = Math.min(100, pct);
                const status =
                  pct > 100 ? 'over' : pct >= 85 ? 'planned' : 'normal';
                const statusLabel =
                  status === 'over'
                    ? 'Сверх лимита'
                    : status === 'planned'
                      ? 'Плановая замена'
                      : 'В норме';
                const tone =
                  status === 'over'
                    ? 'var(--status-crit)'
                    : status === 'planned'
                      ? 'var(--status-warn)'
                      : 'var(--status-ok)';
                const showStopDot = fillWidth < 96;

                return (
                  <li key={record.id} className="eh-journal-record">
                    <div className="eh-journal-record-top">
                      <div className="eh-journal-record-meta">
                        <span className="eh-journal-num font-telemetry tabular-nums">
                          #{entryNumber}
                        </span>
                        <span className="eh-journal-date font-telemetry tabular-nums">
                          {record.date}
                        </span>
                        <span
                          className={`eh-journal-status eh-journal-status--${status}`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <div className="eh-journal-hours">
                        <span
                          className="eh-journal-hours-val font-telemetry tabular-nums"
                          style={{ color: tone }}
                        >
                          {record.hoursAtChange.toFixed(1)}
                        </span>
                        <span className="eh-journal-hours-limit font-telemetry tabular-nums">
                          / {record.limitHours} ч
                        </span>
                      </div>
                    </div>

                    <div className="eh-journal-progress-row">
                      <div
                        className="eh-journal-progress-track"
                        role="progressbar"
                        aria-label={`Ресурс масла: ${Math.round(pct)}%`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.min(100, Math.round(pct))}
                      >
                        <div
                          className="eh-journal-progress-fill"
                          style={{
                            width: `${fillWidth.toFixed(1)}%`,
                            backgroundColor: tone,
                          }}
                        />
                        {showStopDot && (
                          <span
                            className="eh-journal-progress-stop"
                            style={{ backgroundColor: tone }}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <span className="eh-journal-progress-pct font-telemetry tabular-nums">
                        {Math.round(pct)}%
                      </span>
                    </div>

                    <div className="eh-journal-metrics">
                      <div className="eh-journal-metric">
                        <span className="eh-journal-metric-label">
                          Пробег (оценка)
                        </span>
                        <span className="eh-journal-metric-val font-telemetry tabular-nums">
                          {record.estimatedKm.toLocaleString('ru-RU')}{' '}
                          <span className="eh-journal-metric-unit font-ui">
                            км
                          </span>
                        </span>
                      </div>

                      <div className="eh-journal-metric">
                        <span className="eh-journal-metric-label">
                          Холодный ДВС
                        </span>
                        <span className="eh-journal-metric-val font-telemetry tabular-nums">
                          {record.coldHours.toFixed(1)}{' '}
                          <span className="eh-journal-metric-unit font-ui">
                            ч
                          </span>
                        </span>
                      </div>

                      <div className="eh-journal-metric">
                        <span className="eh-journal-metric-label">
                          Доля ХХ
                        </span>
                        <span className="eh-journal-metric-val font-telemetry tabular-nums">
                          {record.idleSharePct}{' '}
                          <span className="eh-journal-metric-unit font-ui">
                            %
                          </span>
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <footer className="eh-journal-footer">
          <span className="eh-journal-interval">
            <span className="eh-journal-interval-dot" aria-hidden="true" />
            <span>
              Текущий интервал с{' '}
              <strong className="eh-journal-interval-date font-telemetry tabular-nums">
                {intervalStartDate}
              </strong>
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="eh-journal-footer-close"
          >
            Закрыть
          </button>
        </footer>
      </div>
    </div>
  );
}
