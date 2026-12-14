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

function EmptyOilCanWireframe({ isDark }: { isDark: boolean }) {
  return (
    <svg
      width="88"
      height="58"
      viewBox="0 0 88 58"
      fill="none"
      className="mx-auto mb-3.5"
      aria-hidden="true"
    >
      {/* Minimalist OEM wireframe oil-can silhouette */}
      <path
        d="M15 26H43L52 21L70 25L68 29L52 28L47 41H19L15 26Z"
        stroke="var(--text-secondary)"
        strokeOpacity={isDark ? 0.68 : 0.72}
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      {/* Left handle loop */}
      <path
        d="M15 28H9C7.3 28 6 29.3 6 31V35C6 36.7 7.3 38 9 38H17"
        stroke="var(--text-secondary)"
        strokeOpacity={isDark ? 0.62 : 0.68}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Top filler cap */}
      <path
        d="M25 26V21.5M20.5 21.5H29.5"
        stroke="var(--text-secondary)"
        strokeOpacity={isDark ? 0.68 : 0.72}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Internal oil level hairline */}
      <path
        d="M20 34H45"
        stroke="var(--accent)"
        strokeOpacity="0.65"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeDasharray="3 3"
      />
      {/* Calibrated accent oil drop from spout */}
      <path
        d="M74.5 32.5C74.5 32.5 79 38.4 79 41.3C79 43.8 77 45.8 74.5 45.8C72 45.8 70 43.8 70 41.3C70 38.4 74.5 32.5 74.5 32.5Z"
        fill="color-mix(in srgb, var(--accent) 20%, transparent)"
        stroke="var(--accent)"
        strokeWidth="1.6"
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
        className="eh-card eh-modal-dialog flex max-h-[82vh] w-full max-w-[660px] flex-col"
      >
        {/* Header */}
        <header className="eh-card-header !py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <ClipboardList
              className="h-4 w-4 shrink-0 text-[var(--accent)]"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <h2
              id="oil-journal-title"
              className="truncate text-[13.5px] font-semibold tracking-[0.06em] text-[var(--text-primary)]"
            >
              ЖУРНАЛ ЗАМЕН МАСЛА
            </h2>
            <span className="eh-meta-badge font-telemetry tabular-nums">
              {journal.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть журнал замен масла"
            data-testid="oil-journal-close"
            style={{ width: 44, height: 44 }}
            className="eh-icon-btn shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <X className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3.5">
          {journal.length === 0 ? (
            <div
              data-testid="oil-journal-empty"
              className="eh-recessed flex flex-col items-center justify-center px-6 py-9 text-center"
            >
              <EmptyOilCanWireframe isDark={isDark} />
              <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                Записей о замене масла пока нет
              </p>
              <p className="mt-1.5 max-w-[420px] text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Записи добавляются автоматически после подтверждения «Замена масла
                (сброс)» в карточке управления интервалом.
              </p>
            </div>
          ) : (
            <ol
              data-testid="oil-journal-list"
              className="flex flex-col gap-2.5"
            >
              {journal.map((record, index) => {
                const entryNumber = journal.length - index;
                const ratio =
                  record.limitHours > 0
                    ? Math.min(100, Math.max(0, (record.hoursAtChange / record.limitHours) * 100))
                    : 0;
                const isOverdue = record.hoursAtChange >= record.limitHours;
                const isNearLimit =
                  !isOverdue && record.limitHours - record.hoursAtChange <= 25;
                const barColor = isOverdue
                  ? 'var(--status-crit)'
                  : isNearLimit
                    ? 'var(--status-warn)'
                    : 'var(--accent)';

                return (
                  <li
                    key={record.id}
                    className="eh-recessed eh-journal-row flex flex-col gap-2.5 px-3.5 py-3"
                  >
                    {/* Top row: sequence # + date + hours / limit */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="eh-meta-badge font-telemetry tabular-nums text-[11px]">
                          #{entryNumber}
                        </span>
                        <span className="font-telemetry tabular-nums text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {record.date}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-1.5">
                        <span
                          className="font-telemetry tabular-nums text-[16px] font-bold leading-none"
                          style={{ color: barColor }}
                        >
                          {record.hoursAtChange.toFixed(1)}
                        </span>
                        <span className="font-telemetry tabular-nums text-[11.5px] font-medium text-[var(--text-muted)]">
                          / {record.limitHours} ч
                        </span>
                      </div>
                    </div>

                    {/* Subtle resource bar */}
                    <div className="h-[4px] w-full overflow-hidden rounded-full bg-[var(--border-divider)]/60">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${ratio.toFixed(1)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>

                    {/* Bottom metrics grid: estimatedKm, coldHours, idleSharePct */}
                    <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11.5px]">
                      <div className="flex flex-col">
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          Пробег (оценка)
                        </span>
                        <span className="font-telemetry tabular-nums font-semibold text-[var(--text-primary)]">
                          {record.estimatedKm.toLocaleString('ru-RU')}{' '}
                          <span className="font-ui text-[10.5px] font-normal text-[var(--text-secondary)]">
                            км
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-col">
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          Холодный ДВС
                        </span>
                        <span className="font-telemetry tabular-nums font-semibold text-[var(--text-primary)]">
                          {record.coldHours.toFixed(1)}{' '}
                          <span className="font-ui text-[10.5px] font-normal text-[var(--text-secondary)]">
                            ч
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-col text-right">
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          Доля ХХ
                        </span>
                        <span className="font-telemetry tabular-nums font-semibold text-[var(--text-primary)]">
                          {record.idleSharePct}{' '}
                          <span className="font-ui text-[10.5px] font-normal text-[var(--text-secondary)]">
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

        {/* Compact footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[var(--border-divider)]/70 px-4 py-2.5 text-[11.5px] text-[var(--text-secondary)]">
          <span>
            Текущий интервал с{' '}
            <strong className="font-telemetry tabular-nums font-semibold text-[var(--text-primary)]">
              {intervalStartDate}
            </strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ minHeight: 44 }}
            className="eh-step-btn !w-auto cursor-pointer px-5 text-[12px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Закрыть
          </button>
        </footer>
      </div>
    </div>
  );
}
