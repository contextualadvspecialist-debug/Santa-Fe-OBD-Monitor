import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PlugZap,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { CardAlertLevel, ChannelPollResult, DtcCode } from '../types/dashboard';
import { DashboardCard } from './ui/DashboardCard';
import { StatusTag } from './ui/StatusTag';

interface DtcScreenProps {
  scanState: 'idle' | 'scanning' | 'done';
  channels: ChannelPollResult[];
  foundCodes: DtcCode[];
  lastScanTime: string | null;
  ecuConnected: boolean;
  scanError: string | null;
  onOpenEcuConnect: () => void;
  onStartScan: () => void;
}

export function DtcScreen({
  scanState,
  channels,
  foundCodes,
  lastScanTime,
  ecuConnected,
  scanError,
  onOpenEcuConnect,
  onStartScan,
}: DtcScreenProps) {
  const dtcCardAlert: CardAlertLevel | undefined =
    scanState === 'done' && foundCodes.length > 0
      ? foundCodes.some((c) => c.severity === 'critical')
        ? 'critical'
        : 'warning'
      : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 [@media(max-height:640px)]:gap-2.5">
      {/* Top Diagnostic Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-divider)] pb-3.5 [@media(max-height:640px)]:pb-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
            Диагностика ошибок (DTC)
          </h1>
          <StatusTag
            level="normal"
            label="Только чтение · Mode 03 / 07"
            icon="shield"
          />
        </div>

        <div className="flex items-center gap-2.5">
          {!ecuConnected && (
            <button
              type="button"
              onClick={onOpenEcuConnect}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap transition-colors hover:border-[var(--accent-border)]"
            >
              <PlugZap className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <span>Подключить ЭБУ</span>
            </button>
          )}

          <button
            type="button"
            disabled={scanState === 'scanning' || !ecuConnected}
            onClick={onStartScan}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full px-5 text-xs font-bold whitespace-nowrap transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-on-solid)',
            }}
          >
            <RefreshCw
              className={`h-4 w-4 ${scanState === 'scanning' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {scanState === 'scanning' ? 'Сканирование...' : 'Проверить ошибки'}
            </span>
          </button>
        </div>
      </div>

      {/* Two tall columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-2 [@media(max-height:640px)]:gap-2.5">
        {/* 01 Polling Channels */}
        <DashboardCard
          icon={<Radio className="h-4 w-4" />}
          titlePrefix={
            <span className="font-telemetry text-xs text-[var(--text-muted)]">
              01
            </span>
          }
          title="Каналы опроса (Santa Fe III)"
          className="min-h-0"
          bodyClassName="min-h-0 gap-4 overflow-y-auto pt-4 [@media(max-height:640px)]:gap-2.5 [@media(max-height:640px)]:pt-2.5"
        >
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Нажмите «Проверить ошибки», чтобы выполнить безопасное чтение
            сохранённых (Mode 03) и текущих/ожидающих (Mode 07 — рабочий канал
            пропусков P0300–P0304) кодов по ДВС 7E0 и АКПП 7E1.
          </p>

          {scanState !== 'idle' && (
            <ul className="mt-2 flex flex-col divide-y divide-[var(--border-divider)] rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card-recessed)] px-3.5">
              {channels.map((ch) => (
                <li
                  key={ch.id}
                  className="flex items-center justify-between gap-3 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-telemetry font-semibold text-[var(--text-primary)]">
                        {ch.ecu}
                      </span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="font-telemetry text-[var(--text-secondary)]">
                        {ch.mode}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {ch.label}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {ch.latencyMs !== undefined && (
                      <span className="font-telemetry text-[11px] text-[var(--text-muted)]">
                        {ch.latencyMs} мс
                      </span>
                    )}
                    {ch.status === 'polling' && (
                      <Loader2
                        className="h-4 w-4 animate-spin text-[var(--accent)]"
                        aria-label="Опрос канала"
                      />
                    )}
                    {ch.status === 'ok' && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-ok)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Чисто</span>
                      </span>
                    )}
                    {ch.status === 'fault' && (
                      <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--status-warn)]">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="tabular-nums">Найдено: {ch.foundCount}</span>
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {lastScanTime && scanState === 'done' && (
            <p className="mt-auto text-xs text-[var(--text-muted)]">
              Последний опрос выполнен в {lastScanTime} · сброс Mode 04 отключён
            </p>
          )}
        </DashboardCard>

        {/* 02 Found Codes */}
        <DashboardCard
          icon={<ShieldAlert className="h-4 w-4" />}
          titlePrefix={
            <span className="font-telemetry text-xs text-[var(--text-muted)]">
              02
            </span>
          }
          title="Найденные коды"
          alertLevel={dtcCardAlert}
          headerRight={
            scanState === 'done' ? (
              <span className="font-telemetry text-xs tabular-nums text-[var(--text-secondary)]">
                Всего: {foundCodes.length}
              </span>
            ) : undefined
          }
          className="min-h-0"
          bodyClassName="min-h-0 pt-4 [@media(max-height:640px)]:pt-2.5"
        >
          {scanError && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-[var(--status-crit-badge-border)] bg-[var(--status-crit-badge-bg)] px-3.5 py-2.5 text-xs text-[var(--status-crit-badge-text)]"
            >
              {scanError}
            </div>
          )}

          {scanState === 'idle' && (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
              <ShieldCheck
                className="mb-3 h-9 w-9 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {ecuConnected
                  ? 'Сканирование ещё не запускалось'
                  : 'Ожидание подключения к ЭБУ'}
              </h3>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                {ecuConnected
                  ? 'Сброс ошибок (Mode 04) заблокирован политикой безопасности'
                  : 'Подключите адаптер ELM327 для безопасного чтения кодов из блоков 7E0 и 7E1'}
              </p>
            </div>
          )}

          {scanState === 'scanning' && (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
              <Loader2
                className="mb-3 h-9 w-9 animate-spin text-[var(--accent)]"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Опрос блоков 7E0 и 7E1...
              </h3>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Чтение сохранённых (Mode 03) и ожидающих (Mode 07) кодов
              </p>
            </div>
          )}

          {scanState === 'done' && foundCodes.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center">
              <CheckCircle2
                className="mb-3 h-9 w-9 text-[var(--status-ok)]"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                Ошибок не найдено
              </h3>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Блоки ДВС 7E0 и АКПП 7E1 не содержат активных или ожидающих кодов
              </p>
            </div>
          )}

          {scanState === 'done' && foundCodes.length > 0 && (
            <ul
              data-testid="dtc-codes-list"
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
            >
              {foundCodes.map((dtc) => {
                const isCrit = dtc.severity === 'critical';
                const isStored = dtc.mode === 'Mode 03';
                return (
                  <li
                    key={`${dtc.ecu}-${dtc.mode}-${dtc.code}`}
                    className="shrink-0 rounded-xl border border-[var(--border-divider)] bg-[var(--bg-card)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="font-telemetry text-base font-bold"
                          style={{
                            color: isCrit
                              ? 'var(--status-crit)'
                              : 'var(--status-warn)',
                          }}
                        >
                          {dtc.code}
                        </span>
                        <span className="text-xs text-[var(--text-secondary)]">
                          {dtc.ecu} · {dtc.mode}
                        </span>
                      </div>
                      <StatusTag
                        level={isCrit ? 'critical' : 'warning'}
                        label={isStored ? 'Сохранённый' : 'Ожидающий'}
                      />
                    </div>
                    <h4 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                      {dtc.title}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {dtc.description}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </DashboardCard>
      </div>
    </div>
  );
}
