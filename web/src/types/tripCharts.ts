export type TripChannelId = 'speed' | 'rpm' | 'voltage' | 'coolant' | 'atf' | 'gear';

export interface TripPoint {
  ts: number;
  speed: number | null;
  rpm: number | null;
  voltage: number | null;
  coolant: number | null;
  atf: number | null;
  gear: number | null;
}

export interface TripChannel {
  id: TripChannelId;
  label: string;
  unit: string;
  colorDark: string;
  colorLight: string;
  /** Base physical range before auto-extension */
  min: number;
  max: number;
  stepped: boolean;
  decimals: number;
}

export type TripPresetId = 'all' | 'warmup' | 'drive' | 'power';
export type TripPresetSelection = TripPresetId | 'custom';

export interface TripPreset {
  id: TripPresetId;
  label: string;
  channels: TripChannelId[];
}

export interface TripWindowOption {
  seconds: number;
  label: string;
}

export type TripRecordingStatus = 'idle' | 'recording' | 'finished';
export type TripUiTheme = 'dark' | 'light';

export interface StoredTrip {
  version: 1;
  id: string;
  /** Local calendar day key YYYY-MM-DD */
  dayKey: string;
  startedAt: number;
  endedAt: number;
  points: TripPoint[];
}

export const TRIP_CHANNELS: readonly TripChannel[] = [
  {
    id: 'speed',
    label: 'Скорость',
    unit: 'км/ч',
    colorDark: '#38bdf8',
    colorLight: '#0284c7',
    min: 0,
    max: 180,
    stepped: false,
    decimals: 0,
  },
  {
    id: 'rpm',
    label: 'Обороты',
    unit: 'об/мин',
    colorDark: '#a78bfa',
    colorLight: '#7c3aed',
    min: 0,
    max: 6500,
    stepped: false,
    decimals: 0,
  },
  {
    id: 'voltage',
    label: 'Бортсеть',
    unit: 'В',
    colorDark: '#34d399',
    colorLight: '#059669',
    min: 11.0,
    max: 15.5,
    stepped: false,
    decimals: 2,
  },
  {
    id: 'coolant',
    label: 'Темп. ОЖ',
    unit: '°C',
    colorDark: '#fb7185',
    colorLight: '#e11d48',
    min: 0,
    max: 120,
    stepped: false,
    decimals: 0,
  },
  {
    id: 'atf',
    label: 'Темп. АКПП',
    unit: '°C',
    colorDark: '#fb923c',
    colorLight: '#c2410c',
    min: 0,
    max: 120,
    stepped: false,
    decimals: 0,
  },
  {
    id: 'gear',
    label: 'Передача',
    unit: '',
    colorDark: '#cbd5e1',
    colorLight: '#334155',
    min: 0,
    max: 6,
    stepped: true,
    decimals: 0,
  },
];

export const TRIP_PRESETS: readonly TripPreset[] = [
  {
    id: 'all',
    label: 'Все (6)',
    channels: ['speed', 'rpm', 'voltage', 'coolant', 'atf', 'gear'],
  },
  {
    id: 'warmup',
    label: 'Прогрев',
    channels: ['coolant', 'atf', 'speed'],
  },
  {
    id: 'drive',
    label: 'АКПП / Ход',
    channels: ['rpm', 'speed', 'gear'],
  },
  {
    id: 'power',
    label: 'Питание',
    channels: ['voltage', 'rpm'],
  },
];

export const TRIP_WINDOW_OPTIONS: readonly TripWindowOption[] = [
  { seconds: 120, label: '2м' },
  { seconds: 600, label: '10м' },
  { seconds: 1800, label: '30м' },
  { seconds: 0, label: 'Вся' },
];
