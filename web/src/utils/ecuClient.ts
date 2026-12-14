import type {
  DtcCode,
  EcuConnectionState,
  EcuTransportType,
  TelemetryData,
} from '../types/dashboard';
import type { TelemetryState } from '../domain/model/types';
import { DEFAULT_TCU_CONFIG } from '../domain/model/defaults';
import { DtcParser, describeDtcCode } from '../domain/parser/DtcParser';
import type { EngineHoursTick } from '../domain/hours/EngineHoursTracker';
import { PollingController } from '../data/obd/PollingController';
import { Elm327Client } from '../data/obd/Elm327Client';
import type { ObdTransport } from '../data/transport/ObdTransport';
import { WebSerialTransport } from '../data/transport/WebSerialTransport';
import {
  BleTransport,
  isWebBluetoothSupported,
  writeBleCharacteristic,
  type BluetoothRemoteGATTCharacteristicLike,
} from '../data/transport/BleTransport';

export { writeBleCharacteristic };
export type { BluetoothRemoteGATTCharacteristicLike };

const CONNECT_TIMEOUT_MS = 20_000;
const DTC_CHANNEL_TIMEOUT_MS = 1500;
const ELM_PROTOCOL = 'ISO 15765-4 CAN (500 kbps)';

const KNOWN_DTC_DISPLAY: Record<
  string,
  { title: string; description: string; severity: 'warning' | 'critical' }
> = {
  P0300: {
    title: 'Случайные/множественные пропуски воспламенения',
    description:
      'Зафиксированы множественные пропуски зажигания. Проверьте свечи, катушки, топливное давление и подсос воздуха.',
    severity: 'critical',
  },
  P0301: {
    title: 'Пропуски воспламенения в цилиндре №1',
    description: 'Проверьте катушку зажигания, свечу и форсунку 1-го цилиндра.',
    severity: 'warning',
  },
  P0302: {
    title: 'Пропуски воспламенения в цилиндре №2',
    description: 'Проверьте катушку зажигания, свечу и форсунку 2-го цилиндра.',
    severity: 'warning',
  },
  P0303: {
    title: 'Пропуски воспламенения в цилиндре №3',
    description: 'Проверьте катушку зажигания, свечу и форсунку 3-го цилиндра.',
    severity: 'warning',
  },
  P0304: {
    title: 'Пропуски воспламенения в цилиндре №4',
    description: 'Проверьте катушку зажигания, свечу и форсунку 4-го цилиндра.',
    severity: 'warning',
  },
  P0741: {
    title: 'Эффективность муфты блокировки ГДТ (TCC)',
    description:
      'Повышенное проскальзывание гидротрансформатора в режиме блокировки. Проверьте уровень и состояние ATF SP-IV.',
    severity: 'critical',
  },
  P0711: {
    title: 'Датчик температуры жидкости АКПП (диапазон/характеристика)',
    description:
      'Отклонение показаний датчика температуры ATF. Проверьте цепь датчика и уровень жидкости АКПП.',
    severity: 'warning',
  },
};

export interface EcuClientCallbacks {
  onTelemetry: (patch: Partial<TelemetryData>) => void;
  onConnectionChange: (state: EcuConnectionState) => void;
  /** Engine hours ticks from the verified PollingController (011F watermark). */
  onHoursTick?: (tick: EngineHoursTick) => void;
}

export const INITIAL_ECU_CONNECTION: EcuConnectionState = {
  status: 'disconnected',
  transport: null,
  adapterName: null,
  protocol: null,
  lastFrameAt: null,
  errorMessage: null,
};

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export { isWebBluetoothSupported };

export type EcuTransportSupport = Record<
  Extract<EcuTransportType, 'serial' | 'bluetooth'>,
  boolean
>;

interface ElmLink {
  kind: 'elm';
  transport: ObdTransport;
  elm: Elm327Client;
  controller: PollingController;
  source: 'serial' | 'bluetooth';
  adapterName: string;
  unsubscribe: () => void;
}

interface WsLink {
  kind: 'ws';
  ws: WebSocket;
}

interface BridgeLink {
  kind: 'bridge';
}

type ActiveLink = ElmLink | WsLink | BridgeLink;

interface PendingConnect {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  settled: boolean;
}

function parseGearNumber(gear: string): number {
  if (gear >= '1' && gear <= '6') {
    return Number(gear);
  }
  return 0;
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function mapSnapshotToPatch(
  snapshot: TelemetryState,
): Partial<TelemetryData> | null {
  if (snapshot.connectionState.kind !== 'Connected') {
    return null;
  }
  const patch: Partial<TelemetryData> = {};
  const standby = snapshot.isAccStandby;

  if (snapshot.rpm !== null) {
    patch.rpm = snapshot.rpm;
  } else if (standby) {
    patch.rpm = 0;
  }
  if (snapshot.speedKmh !== null) {
    patch.speedKmh = snapshot.speedKmh;
  } else if (standby) {
    patch.speedKmh = 0;
  }
  if (snapshot.coolantTempC !== null) patch.coolantTempC = snapshot.coolantTempC;
  if (snapshot.cvvtOilTempC !== null) patch.oilTempC = snapshot.cvvtOilTempC;
  if (snapshot.atfTempC !== null) patch.atfTempC = snapshot.atfTempC;
  if (snapshot.mapKpa !== null) patch.mapKpa = snapshot.mapKpa;
  if (snapshot.engineLoadPct !== null) patch.engineLoadPct = snapshot.engineLoadPct;

  let selector: TelemetryData['selector'] | null = null;
  if (
    snapshot.selector === 'P' ||
    snapshot.selector === 'R' ||
    snapshot.selector === 'N' ||
    snapshot.selector === 'D'
  ) {
    selector = snapshot.selector;
  } else if (snapshot.selector === 'M') {
    selector = 'D';
  }
  if (selector) {
    patch.selector = selector;
    patch.gear = selector === 'D' ? parseGearNumber(snapshot.gear) : 0;
  } else if (snapshot.gear >= '1' && snapshot.gear <= '6') {
    patch.selector = 'D';
    patch.gear = parseGearNumber(snapshot.gear);
  }

  if (typeof snapshot.tccLocked === 'boolean') patch.tccLocked = snapshot.tccLocked;
  if (snapshot.slipRpm !== null && Number.isFinite(snapshot.slipRpm)) {
    patch.tccSlipRpm = snapshot.slipRpm;
  }
  if (snapshot.ecuVoltageV !== null && snapshot.ecuVoltageV > 0) {
    patch.ecuVoltage = snapshot.ecuVoltageV;
  }
  if (snapshot.obdVoltageV !== null && snapshot.obdVoltageV > 0) {
    patch.obdVoltage = snapshot.obdVoltageV;
  }
  if (snapshot.crankMinVoltageV !== null && snapshot.crankMinVoltageV > 0) {
    patch.minCrankVoltage = snapshot.crankMinVoltageV;
  }
  return patch;
}

function mapDtcEntry(entry: {
  code: string;
  description: string;
}, ecu: DtcCode['ecu'], mode: DtcCode['mode']): DtcCode {
  const known = KNOWN_DTC_DISPLAY[entry.code];
  const fallbackDescription = entry.description || describeDtcCode(entry.code);
  return {
    code: entry.code,
    ecu,
    mode,
    title: known?.title ?? `Код неисправности ${entry.code}`,
    description:
      known?.description ??
      `${fallbackDescription}. Получен из блока ${ecu} по каналу ${mode}. Сброс Mode 04 заблокирован.`,
    severity: known?.severity ?? (mode === 'Mode 03' ? 'critical' : 'warning'),
  };
}

export class EcuObdClient {
  private readonly callbacks: EcuClientCallbacks;
  private state: EcuConnectionState = { ...INITIAL_ECU_CONNECTION };
  private link: ActiveLink | null = null;
  private pending: PendingConnect | null = null;
  private lastFrameAt: number | null = null;
  private latestRunTimeSec: number | null = null;
  private accStandby = false;
  private bridgeLive: {
    rpm: number | null;
    speedKmh: number | null;
    coolantTempC: number | null;
  } = { rpm: null, speedKmh: null, coolantTempC: null };

  constructor(callbacks: EcuClientCallbacks) {
    this.callbacks = callbacks;
  }

  public getConnectionState(): EcuConnectionState {
    return this.state;
  }

  public getLastFrameAt(): number | null {
    return this.lastFrameAt;
  }

  public getLatestRunTimeSec(): number | null {
    return this.latestRunTimeSec;
  }

  public isAccStandby(): boolean {
    return this.accStandby;
  }

  private resetBridgeLive(): void {
    this.bridgeLive = { rpm: null, speedKmh: null, coolantTempC: null };
  }

  private emitBridgeHoursTick(patch: Partial<TelemetryData>): void {
    if (!this.callbacks.onHoursTick) return;
    const rpm = readFiniteNumber(patch.rpm);
    const speedKmh = readFiniteNumber(patch.speedKmh);
    const coolantTempC = readFiniteNumber(patch.coolantTempC);
    if (rpm !== null) this.bridgeLive.rpm = rpm;
    if (speedKmh !== null) this.bridgeLive.speedKmh = speedKmh;
    if (coolantTempC !== null) this.bridgeLive.coolantTempC = coolantTempC;
    if (this.bridgeLive.rpm === null) return;
    const nowMonoMs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    this.callbacks.onHoursTick({
      rpm: this.bridgeLive.rpm,
      speedKmh: this.bridgeLive.speedKmh,
      coolantTempC: this.bridgeLive.coolantTempC,
      runTimeSec: null,
      nowMonoMs,
    });
  }

  private emitState(patch: Partial<EcuConnectionState>): void {
    this.state = { ...this.state, ...patch };
    this.callbacks.onConnectionChange(this.state);
  }

  private settlePending(err?: Error): void {
    const pending = this.pending;
    if (!pending || pending.settled) return;
    pending.settled = true;
    this.pending = null;
    globalThis.clearTimeout(pending.timer);
    if (err) {
      pending.reject(err);
    } else {
      pending.resolve();
    }
  }

  private async teardown(emitReset: boolean): Promise<void> {
    this.settlePending(new Error('Подключение прервано'));
    const link = this.link;
    this.link = null;
    this.lastFrameAt = null;
    this.latestRunTimeSec = null;
    this.accStandby = false;
    this.resetBridgeLive();

    if (link?.kind === 'elm') {
      link.unsubscribe();
      link.controller.stop();
      try {
        await link.transport.disconnect();
      } catch {
        // Ignore teardown cleanup error
      }
      link.elm.resetHeaderCache();
    } else if (link?.kind === 'ws') {
      const ws = link.ws;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // Ignore WebSocket close error
      }
    }

    if (emitReset) {
      this.state = { ...INITIAL_ECU_CONNECTION };
      this.callbacks.onConnectionChange(this.state);
    }
  }

  public async connectSerial(baudRate = 38400): Promise<void> {
    if (!isWebSerialSupported()) {
      const msg = 'Web Serial API не поддерживается в этом браузере.';
      this.emitState({
        status: 'error',
        transport: null,
        adapterName: null,
        protocol: null,
        lastFrameAt: null,
        errorMessage: msg,
      });
      throw new Error(msg);
    }

    await this.teardown(false);
    this.emitState({
      status: 'connecting',
      transport: 'serial',
      adapterName: 'USB ELM327',
      protocol: null,
      lastFrameAt: null,
      errorMessage: null,
    });

    const transport = new WebSerialTransport();
    try {
      if (!transport.hasSelectedPort()) {
        await transport.requestUsbPort();
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Не удалось выбрать USB-порт адаптера';
      this.emitState({
        status: 'error',
        transport: null,
        adapterName: null,
        protocol: null,
        lastFrameAt: null,
        errorMessage: message,
      });
      throw err instanceof Error ? err : new Error(message);
    }

    await this.connectElm(transport, 'serial', 'USB ELM327', baudRate);
  }

  public async connectBluetooth(): Promise<void> {
    if (!isWebBluetoothSupported()) {
      const msg = 'Web Bluetooth API не поддерживается в этом браузере.';
      this.emitState({
        status: 'error',
        transport: null,
        adapterName: null,
        protocol: null,
        lastFrameAt: null,
        errorMessage: msg,
      });
      throw new Error(msg);
    }

    await this.teardown(false);
    this.emitState({
      status: 'connecting',
      transport: 'bluetooth',
      adapterName: 'BLE ELM327',
      protocol: null,
      lastFrameAt: null,
      errorMessage: null,
    });

    const transport = new BleTransport();
    await this.connectElm(transport, 'bluetooth', 'BLE ELM327', 38400);
  }

  private async connectElm(
    transport: ObdTransport,
    source: 'serial' | 'bluetooth',
    adapterName: string,
    baudRate: number,
  ): Promise<void> {
    const elm = new Elm327Client(() => transport);
    const controller = new PollingController(
      () => transport,
      elm,
      {
        baudRate,
        enableEcoPids: true,
        tcuConfig: DEFAULT_TCU_CONFIG,
      },
      (tick) => {
        if (tick.runTimeSec !== null) {
          this.latestRunTimeSec = tick.runTimeSec;
        }
        this.callbacks.onHoursTick?.(tick);
      },
    );

    const link: ElmLink = {
      kind: 'elm',
      transport,
      elm,
      controller,
      source,
      adapterName,
      unsubscribe: () => {},
    };

    const outcome = new Promise<void>((resolve, reject) => {
      const timer = globalThis.setTimeout(() => {
        this.settlePending(new Error('Таймаут подключения к адаптеру ELM327'));
      }, CONNECT_TIMEOUT_MS);
      this.pending = { resolve, reject, timer, settled: false };
    });

    link.unsubscribe = controller.subscribeTelemetry((snapshot) => {
      this.handleElmSnapshot(link, snapshot);
    });
    this.link = link;
    controller.start();

    try {
      await outcome;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Не удалось подключиться к ELM327';
      if (this.link === link) {
        await this.teardown(false);
        this.emitState({
          status: 'error',
          transport: null,
          adapterName: null,
          protocol: null,
          lastFrameAt: null,
          errorMessage: message,
        });
      }
      throw err instanceof Error ? err : new Error(message);
    }
  }

  private handleElmSnapshot(link: ElmLink, snapshot: TelemetryState): void {
    if (this.link !== link) {
      return;
    }
    const kind = snapshot.connectionState.kind;

    if (kind === 'Error') {
      const message =
        snapshot.lastError ??
        (snapshot.connectionState.kind === 'Error'
          ? snapshot.connectionState.message
          : null) ??
        'Ошибка связи с ЭБУ';
      if (this.pending) {
        this.settlePending(new Error(message));
        return;
      }
      this.lastFrameAt = null;
      this.accStandby = false;
      if (this.state.status !== 'error' || this.state.errorMessage !== message) {
        this.emitState({
          status: 'error',
          transport: link.source,
          adapterName: link.adapterName,
          protocol: this.state.protocol,
          lastFrameAt: null,
          errorMessage: message,
        });
      }
      return;
    }

    if (
      kind === 'Connecting' ||
      kind === 'Initializing' ||
      kind === 'Reconnecting' ||
      kind === 'WaitingForPermission'
    ) {
      if (this.pending) {
        return;
      }
      this.lastFrameAt = null;
      if (this.state.status !== 'connecting') {
        this.emitState({
          status: 'connecting',
          transport: link.source,
          adapterName: link.adapterName,
          protocol: this.state.protocol,
          lastFrameAt: null,
          errorMessage: null,
        });
      }
      return;
    }

    if (kind === 'Connected') {
      const now = Date.now();
      this.lastFrameAt = now;
      this.accStandby = snapshot.isAccStandby === true;
      this.settlePending();

      const resolvedAdapterName =
        link.source === 'bluetooth' && link.transport instanceof BleTransport
          ? link.transport.getDeviceName() ?? link.adapterName
          : link.adapterName;

      const patch = mapSnapshotToPatch(snapshot);
      if (
        this.state.status !== 'connected' ||
        this.state.errorMessage !== null ||
        this.state.transport !== link.source
      ) {
        this.emitState({
          status: 'connected',
          transport: link.source,
          adapterName: resolvedAdapterName,
          protocol: ELM_PROTOCOL,
          lastFrameAt: now,
          errorMessage: null,
        });
      }
      if (patch && Object.keys(patch).length > 0) {
        this.callbacks.onTelemetry(patch);
      }
    }
  }

  public async connectWebSocket(url: string): Promise<void> {
    const trimmed = url.trim();
    if (!/^wss?:\/\/.+/i.test(trimmed)) {
      const msg = 'Укажите корректный адрес ws:// или wss:// шлюза OBD-II';
      this.emitState({
        status: 'error',
        transport: null,
        adapterName: null,
        protocol: null,
        lastFrameAt: null,
        errorMessage: msg,
      });
      throw new Error(msg);
    }

    await this.teardown(false);
    this.resetBridgeLive();
    this.emitState({
      status: 'connecting',
      transport: 'websocket',
      adapterName: trimmed,
      protocol: null,
      lastFrameAt: null,
      errorMessage: null,
    });

    await new Promise<void>((resolve, reject) => {
      try {
        const ws = new WebSocket(trimmed);
        const link: WsLink = { kind: 'ws', ws };
        this.link = link;

        const timeout = globalThis.setTimeout(() => {
          ws.close();
          if (this.link === link) {
            this.link = null;
          }
          const msg = 'Таймаут подключения к локальному шлюзу ЭБУ';
          this.emitState({
            status: 'error',
            transport: null,
            adapterName: null,
            protocol: null,
            lastFrameAt: null,
            errorMessage: msg,
          });
          reject(new Error(msg));
        }, 6000);

        ws.onopen = () => {
          globalThis.clearTimeout(timeout);
          const connectedAt = Date.now();
          this.lastFrameAt = connectedAt;
          this.accStandby = false;
          this.emitState({
            status: 'connected',
            transport: 'websocket',
            adapterName: trimmed,
            protocol: 'OBD WebSocket Bridge',
            lastFrameAt: connectedAt,
            errorMessage: null,
          });
          resolve();
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(String(event.data)) as Partial<TelemetryData>;
            if (payload && typeof payload === 'object') {
              this.recordBridgeFrame();
              this.callbacks.onTelemetry(payload);
              this.emitBridgeHoursTick(payload);
            }
          } catch {
            // Ignore non-JSON frames
          }
        };

        ws.onerror = () => {
          globalThis.clearTimeout(timeout);
          if (this.link === link) {
            this.link = null;
          }
          const msg = 'Ошибка соединения со шлюзом ЭБУ';
          this.emitState({
            status: 'error',
            transport: null,
            adapterName: null,
            protocol: null,
            lastFrameAt: null,
            errorMessage: msg,
          });
          reject(new Error(msg));
        };

        ws.onclose = () => {
          if (this.link === link && this.state.status === 'connected') {
            this.link = null;
            this.lastFrameAt = null;
            this.accStandby = false;
            this.resetBridgeLive();
            this.state = { ...INITIAL_ECU_CONNECTION };
            this.callbacks.onConnectionChange(this.state);
          }
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка WebSocket';
        this.emitState({
          status: 'error',
          transport: null,
          adapterName: null,
          protocol: null,
          lastFrameAt: null,
          errorMessage: msg,
        });
        reject(err instanceof Error ? err : new Error(msg));
      }
    });
  }

  private recordBridgeFrame(): void {
    const now = Date.now();
    this.lastFrameAt = now;
    this.accStandby = false;
    if (this.state.status !== 'connected' || this.state.errorMessage !== null) {
      this.emitState({
        status: 'connected',
        lastFrameAt: now,
        errorMessage: null,
      });
    }
  }

  public markBridgeActive(adapterName = 'Android ГУ Bridge'): void {
    const now = Date.now();
    if (
      this.state.status === 'connected' &&
      this.state.transport === 'bridge' &&
      this.state.adapterName === adapterName &&
      this.state.errorMessage === null
    ) {
      this.lastFrameAt = now;
      return;
    }
    if (this.link !== null && this.link.kind !== 'bridge') {
      void this.teardown(false);
    }
    if (this.link === null) {
      this.link = { kind: 'bridge' };
    }
    this.lastFrameAt = now;
    this.accStandby = false;
    this.emitState({
      status: 'connected',
      transport: 'bridge',
      adapterName,
      protocol: ELM_PROTOCOL,
      lastFrameAt: now,
      errorMessage: null,
    });
  }

  public markStreamStale(
    errorMessage = 'Потерян поток данных от ЭБУ (> 5 с). Показания сброшены.',
  ): void {
    if (this.state.status !== 'connected') return;
    const link = this.link;
    void this.teardown(false);
    const transport = link?.kind === 'elm' ? link.source : null;
    const adapterName = link?.kind === 'elm' ? link.adapterName : this.state.adapterName;
    this.emitState({
      status: 'error',
      transport,
      adapterName,
      lastFrameAt: null,
      errorMessage,
    });
  }

  public async disconnect(): Promise<void> {
    await this.teardown(true);
  }

  /**
   * Read-only single-channel DTC query (Mode 03 stored / Mode 07 pending)
   * routed through the verified ELM327 client + DtcParser. Mode 04 (Clear DTC)
   * is blocked by the client's read-only guard and never transmitted.
   */
  public async pollDtcChannel(
    ecuAddress: '7E0' | '7E1',
    mode: 'Mode 03' | 'Mode 07',
  ): Promise<{ codes: DtcCode[]; latencyMs: number }> {
    if (this.state.status !== 'connected') {
      throw new Error('Нет подключения к ЭБУ');
    }
    const link = this.link;
    if (!link || link.kind !== 'elm') {
      throw new Error(
        'Прямой опрос DTC (Mode 03/07) требует активного ELM327-подключения по USB или Bluetooth',
      );
    }

    const start =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    const ecuLabel: DtcCode['ecu'] =
      ecuAddress === '7E0' ? '7E0 · ДВС' : '7E1 · АКПП';
    const source = ecuAddress === '7E0' ? 'ECM' : 'TCU';
    const respId = ecuAddress === '7E0' ? '7E8' : '7E9';
    const kind = mode === 'Mode 03' ? 'stored' : 'pending';
    const cmd = mode === 'Mode 03' ? '03' : '07';

    link.controller.pausePolling();
    try {
      let raw = '';
      try {
        raw = await link.elm.queryPid(ecuAddress, cmd, DTC_CHANNEL_TIMEOUT_MS);
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        // ELM327 answers "NO DATA" when the ECU has no codes in this channel — not a link failure.
        if (!/NO DATA/i.test(message)) {
          throw err;
        }
      }
      const entries = DtcParser.parse(raw, respId, source, kind);
      const elapsed =
        (typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now()) - start;
      return {
        codes: entries.map((entry) => mapDtcEntry(entry, ecuLabel, mode)),
        latencyMs: Math.max(1, Math.round(elapsed)),
      };
    } finally {
      link.controller.resumePolling();
    }
  }
}
