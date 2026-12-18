import type { TripPoint } from '../types/tripCharts';
import { getNativeBridgeApi } from '../data/transport/NativeBridgeTransport';
import { formatTripClock } from './tripChartRenderer';

const CSV_HEADER =
  'Время;Скорость (км/ч);Обороты (об/мин);Бортсеть (В);Температура ОЖ (°C);Температура АКПП (°C);Передача';

function csvNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  return String(value);
}

export function buildTripCsv(points: readonly TripPoint[]): string {
  const lines: string[] = [CSV_HEADER];
  for (const point of points) {
    lines.push(
      [
        formatTripClock(point.ts),
        csvNumber(point.speed),
        csvNumber(point.rpm),
        point.voltage === null || !Number.isFinite(point.voltage)
          ? ''
          : point.voltage.toFixed(2),
        csvNumber(point.coolant),
        csvNumber(point.atf),
        point.gear === null || !Number.isFinite(point.gear)
          ? ''
          : point.gear <= 0
            ? 'P/N'
            : `D${Math.round(point.gear)}`,
      ].join(';'),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function buildTripFileStamp(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}-${pad2(date.getHours())}-${pad2(date.getMinutes())}`;
}

export function buildTripCsvFileName(date: Date = new Date()): string {
  return `santafe-log-${buildTripFileStamp(date)}.csv`;
}

export type TripExportOutcome = 'saved' | 'shared' | 'picker' | 'cancelled' | 'empty' | 'error';

export function triggerBlobDownload(blob: Blob, filename: string): boolean {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

interface ShareDataWithFiles {
  files?: File[];
  title?: string;
  text?: string;
}

type ShareCapableNavigator = Navigator & {
  share?: (data: ShareDataWithFiles) => Promise<void>;
  canShare?: (data?: ShareDataWithFiles) => boolean;
};

export async function saveTripCsv(points: readonly TripPoint[]): Promise<TripExportOutcome> {
  if (points.length === 0) return 'empty';
  const csv = buildTripCsv(points);
  const fileName = buildTripCsvFileName();

  const nativeApi = getNativeBridgeApi();
  if (nativeApi && typeof nativeApi.saveTripFile === 'function') {
    try {
      return nativeApi.saveTripFile(fileName, 'text/csv', encodeUtf8Base64(csv))
        ? 'picker'
        : 'error';
    } catch (error) {
      console.warn('Нативное сохранение CSV не удалось', error);
      return 'error';
    }
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  return triggerBlobDownload(blob, fileName) ? 'saved' : 'error';
}

export async function shareTripCsv(points: readonly TripPoint[]): Promise<TripExportOutcome> {
  if (points.length === 0) return 'empty';
  const csv = buildTripCsv(points);
  const fileName = buildTripCsvFileName();

  const nativeApi = getNativeBridgeApi();
  if (nativeApi && typeof nativeApi.shareTripFile === 'function') {
    try {
      if (nativeApi.shareTripFile(fileName, 'text/csv', encodeUtf8Base64(csv))) {
        return 'shared';
      }
      return 'error';
    } catch (error) {
      console.warn('Нативный шаринг CSV не удался', error);
      return 'error';
    }
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  if (typeof navigator !== 'undefined') {
    const shareNav = navigator as ShareCapableNavigator;
    if (typeof shareNav.share === 'function') {
      try {
        const file = new File([blob], fileName, { type: 'text/csv' });
        const payload: ShareDataWithFiles = {
          files: [file],
          title: 'Santa Fe OBD — Лог поездки',
          text: 'CSV-лог поездки: скорость, обороты, температура ОЖ и АКПП, бортсеть',
        };
        const canShare =
          typeof shareNav.canShare !== 'function' || shareNav.canShare({ files: [file] });
        if (canShare) {
          await shareNav.share(payload);
          return 'shared';
        }
      } catch (error) {
        const name =
          error && typeof error === 'object' && 'name' in error
            ? String((error as { name?: unknown }).name)
            : '';
        if (name === 'AbortError') return 'cancelled';
      }
    }
  }

  return triggerBlobDownload(blob, fileName) ? 'saved' : 'error';
}
