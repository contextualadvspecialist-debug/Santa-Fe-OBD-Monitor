export type ConnectionState =
  | { kind: "Disconnected" }
  | { kind: "WaitingForPermission" }
  | { kind: "Connecting" }
  | { kind: "Initializing" }
  | { kind: "Connected" }
  | { kind: "Reconnecting" }
  | { kind: "Error"; message: string };

export type GearState =
  | "P"
  | "R"
  | "N"
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "—";

export type SelectorState = "P" | "R" | "N" | "D" | "M" | "—";

export type FuelSystemStatus =
  | "open_cold"
  | "closed"
  | "open_load"
  | "open_fault"
  | "closed_fault";

export interface TcuConfig {
  readonly header: string;
  readonly pid: string;
  readonly atfByteIndex: number;
  readonly atfOffset: number;
  readonly gearByteIndex: number;
  readonly selectorByteIndex: number;
  readonly tccByteIndex: number;
  readonly slipByteIndex: number;
  readonly useGearFallback: boolean;
}

export interface TelemetryState {
  readonly connectionState: ConnectionState;
  readonly rpm: number | null;
  readonly speedKmh: number | null;
  readonly coolantTempC: number | null;
  readonly cvvtOilTempC: number | null;
  readonly atfTempC: number | null;
  readonly gear: GearState;
  readonly selector: SelectorState;
  readonly tccLocked: boolean | null;
  readonly slipRpm: number | null;
  readonly runTimeSec: number | null;
  readonly ecuVoltageV: number | null;
  readonly obdVoltageV: number | null;
  readonly crankMinVoltageV: number | null;
  readonly mapKpa: number | null;
  readonly engineLoadPct: number | null;
  readonly stftPct: number | null;
  readonly ltftPct: number | null;
  readonly fuelSystemStatus: FuelSystemStatus | null;
  readonly intakeAirTempC: number | null;
  readonly isAccStandby: boolean;
  readonly pollingHz: number;
  readonly lastError: string | null;
}

export type LogDirection = "TX" | "RX" | "INFO" | "ERROR";

export interface TerminalLogEntry {
  readonly id: number;
  readonly timestampMs: number;
  readonly direction: LogDirection;
  readonly rawText: string;
  readonly decodedBytes: string | null;
}

export type ViewportPreset = "1280x720" | "2000x1200" | "responsive";

export interface PollingRuntimeConfig {
  readonly baudRate: number;
  readonly enableEcoPids: boolean;
  readonly tcuConfig: TcuConfig;
}
