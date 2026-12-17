import type { TcuConfig, TelemetryState } from "./types";

/**
 * Confirmed Hyundai Santa Fe III (DM) 2.4 G4KE / 6AT (A6MF1-A6MF2) TCU 21A0 layout:
 * [15]=ATF+40, [18:19]=Slip*4+2048, [22]=Selector, [23]=Gear, [24]&0x10=TCC lock-up.
 */
export const DEFAULT_TCU_CONFIG: TcuConfig = {
  header: "7E1",
  pid: "21A0",
  atfByteIndex: 15,
  atfOffset: -40,
  gearByteIndex: 23,
  selectorByteIndex: 22,
  tccByteIndex: 24,
  slipByteIndex: 18,
  useGearFallback: true,
};

export const DEFAULT_TELEMETRY_STATE: TelemetryState = {
  connectionState: { kind: "Disconnected" },
  rpm: null,
  speedKmh: null,
  coolantTempC: null,
  cvvtOilTempC: null,
  atfTempC: null,
  gear: "—",
  selector: "—",
  tccLocked: null,
  slipRpm: null,
  runTimeSec: null,
  ecuVoltageV: null,
  obdVoltageV: null,
  crankMinVoltageV: null,
  mapKpa: null,
  engineLoadPct: null,
  stftPct: null,
  ltftPct: null,
  fuelSystemStatus: null,
  intakeAirTempC: null,
  isAccStandby: false,
  pollingHz: 0,
  lastError: null,
};
