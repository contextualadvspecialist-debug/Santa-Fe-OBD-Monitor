export type NavTabId =
  | 'home'
  | 'custom'
  | 'engine'
  | 'transmission'
  | 'hours'
  | 'battery'
  | 'dtc'
  | 'settings';

export type GearSelector = 'P' | 'R' | 'N' | 'D';

export type StatusLevel = 'cold' | 'normal' | 'warning' | 'critical';
export type CardAlertLevel = 'warning' | 'critical';

export type EcuConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type EcuTransportType = 'serial' | 'bluetooth' | 'websocket' | 'bridge';

export interface EcuConnectionState {
  status: EcuConnectionStatus;
  transport: EcuTransportType | null;
  adapterName: string | null;
  protocol: string | null;
  lastFrameAt: number | null;
  errorMessage: string | null;
}

export type ThemeMode = 'dark' | 'light' | 'auto';
export type BuiltInTelemetryFontId = 'helios' | 'tt-fors' | 'tt-commons';
export type TelemetryFontId = BuiltInTelemetryFontId | `custom-${string}`;

export interface CustomTelemetryFont {
  id: `custom-${string}`;
  name: string;
  fileName: string;
  familyName: string;
  dataUrl: string;
}
export type IconStyleId =
  | 'oem-duotone'
  | 'cockpit-badge'
  | 'micro-hud'
  | 'solid-antiglare';
export type TempStyleId =
  | 'vertical-column'
  | 'wedge-bar'
  | 'arc-dial'
  | 'corridor-hud'
  | 'column-trend';
export type FullscreenVariantId = 'dual-dials';
export type AccentTheme = 'cyan' | 'amber' | 'emerald' | 'ice';
export type ScalePreset = 'compact' | 'standard' | 'large';
export type FrameMode = 'bezel' | 'fullscreen';
export type ContrastMode = 'standard' | 'high';

export interface TelemetryFieldAvailability {
  rpm?: boolean;
  coolantTempC?: boolean;
  atfTempC?: boolean;
  oilTempC?: boolean;
  mapKpa?: boolean;
  engineLoadPct?: boolean;
  ecoActive?: boolean;
  selector?: boolean;
  tcc?: boolean;
}

export interface TelemetryData {
  speedKmh: number;
  rpm: number;
  gear: number; // 1..6 when selector === 'D', 0 otherwise
  selector: GearSelector;
  coolantTempC: number;
  atfTempC: number;
  oilTempC: number;
  mapKpa: number;
  engineLoadPct: number;
  ecoActive: boolean;
  tccSlipRpm: number;
  tccLocked: boolean;
  ecuVoltage: number;
  obdVoltage: number;
  minCrankVoltage: number;
  tripMinutes: number;
  tripDistanceKm: number;
  avgSpeedKmh: number;
  idleSharePct: number;
  coldEngineHours: number;
  availableFields?: TelemetryFieldAvailability;
}

export interface OilChangeRecord {
  id: string;
  date: string;
  hoursAtChange: number;
  limitHours: number;
  estimatedKm: number;
  coldHours: number;
  idleSharePct: number;
}

export interface EngineHoursState {
  currentHours: number;
  limitHours: 200 | 250 | 300;
  intervalStartDate: string;
  journal: OilChangeRecord[];
  /** Accumulated totals across the entire current oil-change interval */
  intervalDistanceKm?: number;
  intervalColdHours?: number;
  intervalIdleHours?: number;
  intervalRunningHours?: number;
}

export interface DtcCode {
  code: string;
  ecu: '7E0 · ДВС' | '7E1 · АКПП';
  mode: 'Mode 03' | 'Mode 07';
  title: string;
  description: string;
  severity: 'warning' | 'critical';
}

export interface ChannelPollResult {
  id: string;
  ecu: string;
  mode: string;
  label: string;
  status: 'idle' | 'polling' | 'ok' | 'fault';
  latencyMs?: number;
  foundCount: number;
}

export interface DashboardSettings {
  vehicleName: string;
  themeMode: ThemeMode;
  telemetryFont: TelemetryFontId;
  iconStyle: IconStyleId;
  tempStyle: TempStyleId;
  fullscreenVariant: FullscreenVariantId;
  accentTheme: AccentTheme;
  scalePreset: ScalePreset;
  frameMode: FrameMode;
  contrastMode: ContrastMode;
  showPidCodes: boolean;
  rpmGlow: boolean;
  coolantWarnC: number;
  atfWarnC: number;
  lowVoltageWarnV: number;
}
