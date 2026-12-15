import { memo, useState } from 'react';
import {
  Cable,
  PlugZap,
  Unplug,
  X,
} from 'lucide-react';
import type { EcuConnectionState } from '../types/dashboard';
import { isWebSerialSupported } from '../utils/ecuClient';

interface EcuConnectionPopoverProps {
  open: boolean;
  onClose: () => void;
  connection: EcuConnectionState;
  onConnectSerial: (baudRate: number) => Promise<void>;
  onDisconnect: () => Promise<void>;
}

const BAUD_RATES = [38400, 115200, 500000] as const;

export const EcuConnectionPopover = memo(
  function EcuConnectionPopover({
  open,
  onClose,
  connection,
  onConnectSerial,
  onDisconnect,
}: EcuConnectionPopoverProps) {
  const [baudRate, setBaudRate] = useState<number>(38400);

  if (!open) return null;

  const serialSupported = isWebSerialSupported();
  const isBusy = connection.status === 'connecting';
  const isConnected = connection.status === 'connected';

  return (
    <>
      <div
        data-testid="ecu-popover-backdrop"
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/45"
      />
      <div
        id="ecu-connection-popover"
        role="dialog"
        aria-label="Подключение к ЭБУ (ELM327 OBD-II)"
        style={{ boxShadow: 'var(--shadow-popover)' }}
        className="absolute top-16 right-4 z-50 max-h-[calc(100%-5rem)] w-[min(390px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 [@media(max-height:640px)]:top-14 [@media(max-height:640px)]:max-h-[calc(100%-4rem)] [@media(max-height:640px)]:p-3"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-divider)] pb-2.5 [@media(max-height:640px)]:pb-1.5">
          <div className="flex items-center gap-2">
            <PlugZap className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Подключение к ЭБУ (OBD-II)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно подключения к ЭБУ"
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Current ECU connection status */}
        <div className="mt-3 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] px-3 py-2.5 [@media(max-height:640px)]:mt-2 [@media(max-height:640px)]:py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {isConnected
                ? connection.adapterName ?? 'ELM327 подключён'
                : isBusy
                  ? 'Инициализация ELM327...'
                  : 'Адаптер не подключён'}
            </span>
            {isConnected && (
              <button
                type="button"
                onClick={() => void onDisconnect()}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--status-crit)] hover:text-[var(--status-crit)]"
              >
                <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Отключить</span>
              </button>
            )}
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            {isConnected
              ? `Протокол: ${connection.protocol ?? 'ISO 15765-4 CAN'} · каналы 7E0 / 7E1`
              : 'Отображаются только реальные показания с ЭБУ автомобиля (7E0 ДВС / 7E1 АКПП).'}
          </p>
          {connection.errorMessage && (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-[var(--status-crit-badge-border)] bg-[var(--status-crit-badge-bg)] px-2.5 py-1.5 text-[11px] text-[var(--status-crit-badge-text)]"
            >
              {connection.errorMessage}
            </p>
          )}
        </div>

        {/* Real hardware adapter transports */}
        <div className="mt-3 space-y-2.5 [@media(max-height:640px)]:mt-2 [@media(max-height:640px)]:space-y-2">
          <div className="rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] p-3 [@media(max-height:640px)]:p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cable className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-semibold text-[var(--text-primary)]">
                    USB ELM327 (Web Serial)
                  </span>
                  <span className="block text-[10.5px] text-[var(--text-muted)]">
                    Проводной адаптер FTDI / CH340 / CP210x
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={!serialSupported || isBusy}
                onClick={() => void onConnectSerial(baudRate).catch(() => undefined)}
                className="min-h-[44px] shrink-0 cursor-pointer rounded-xl border px-3.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                style={{
                  borderColor: 'var(--accent-border)',
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-bright)',
                }}
              >
                Подключить
              </button>
            </div>
            <div className="mt-2.5 border-t border-[var(--border-divider)] pt-2.5 [@media(max-height:640px)]:mt-2 [@media(max-height:640px)]:pt-2">
              <span className="mb-1.5 block text-[11px] text-[var(--text-secondary)]">
                Скорость COM (baud)
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {BAUD_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setBaudRate(rate)}
                    aria-pressed={baudRate === rate}
                    className={`min-h-[44px] cursor-pointer rounded-xl border px-2 font-telemetry tabular-nums text-xs font-semibold transition-colors ${
                      baudRate === rate
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-bright)]'
                        : 'border-[var(--border-divider)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {rate}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
},
  (prev, next) => {
    if (!prev.open && !next.open) return true;
    return (
      prev.open === next.open &&
      prev.connection === next.connection &&
      prev.onClose === next.onClose &&
      prev.onConnectSerial === next.onConnectSerial &&
      prev.onDisconnect === next.onDisconnect
    );
  },
);
