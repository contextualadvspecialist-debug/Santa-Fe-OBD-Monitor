import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TripPoint } from '../types/tripCharts';
import {
  buildTripCsv,
  buildTripCsvFileName,
  buildTripFileStamp,
  saveTripCsv,
  shareTripCsv,
} from './tripExport';

const CSV_HEADER =
  'Время;Скорость (км/ч);Обороты (об/мин);Бортсеть (В);Температура ОЖ (°C);Температура АКПП (°C);Передача';

function point(ts: number, overrides: Partial<TripPoint> = {}): TripPoint {
  return {
    ts,
    speed: 60,
    rpm: 2000,
    voltage: 14.2,
    coolant: 85,
    atf: 70,
    gear: 2,
    ...overrides,
  };
}

function localClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

describe('buildTripCsv', () => {
  it('writes a BOM, exact header and CRLF rows with 6 telemetry channels', () => {
    const ts1 = new Date(2026, 5, 10, 9, 5, 7).getTime();
    const ts2 = ts1 + 1000;
    const csv = buildTripCsv([
      point(ts1),
      point(ts2, {
        speed: 0,
        rpm: 0,
        voltage: 11.9,
        coolant: 12,
        atf: null,
        gear: 0,
      }),
    ]);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines[1]).toBe(
      `${localClock(ts1)};60;2000;14.20;85;70;D2`,
    );
    expect(lines[2]).toBe(`${localClock(ts2)};0;0;11.90;12;;P/N`);
    expect(lines[3]).toBe('');
  });

  it('emits empty cells for null or non-finite sensor values', () => {
    const ts = new Date(2026, 5, 10, 10, 0, 0).getTime();
    const csv = buildTripCsv([
      point(ts, {
        speed: null,
        rpm: Number.NaN,
        voltage: null,
        coolant: null,
        atf: undefined as unknown as number,
        gear: null,
      }),
    ]);
    const row = csv.slice(1).split('\r\n')[1];
    expect(row).toBe(`${localClock(ts)};;;;;;`);
  });

  it('keeps header only for an empty point list', () => {
    const csv = buildTripCsv([]);
    expect(csv).toBe(`\uFEFF${CSV_HEADER}\r\n`);
  });
});

describe('trip export file names', () => {
  it('uses local date-time stamps with zero padding', () => {
    const date = new Date(2026, 0, 5, 7, 9, 30);
    expect(buildTripFileStamp(date)).toBe('2026-01-05-07-09');
    expect(buildTripCsvFileName(date)).toBe('santafe-log-2026-01-05-07-09.csv');
  });
});

describe('saveTripCsv', () => {
  afterEach(() => {
    delete (globalThis as { __SANTA_FE_NATIVE__?: unknown }).__SANTA_FE_NATIVE__;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns empty without opening the picker for no points', async () => {
    const saveTripFile = vi.fn(() => true);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      saveTripFile,
    });
    expect(await saveTripCsv([])).toBe('empty');
    expect(saveTripFile).not.toHaveBeenCalled();
  });

  it('passes the UTF-8 CSV as base64 to the Android save bridge', async () => {
    const saveTripFile = vi.fn(() => true);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      saveTripFile,
    });
    const points = [point(new Date(2026, 5, 10, 9, 5, 7).getTime())];

    expect(await saveTripCsv(points)).toBe('picker');
    expect(saveTripFile).toHaveBeenCalledTimes(1);
    const [fileName, mimeType, base64] = saveTripFile.mock.calls[0] as unknown as [
      string,
      string,
      string,
    ];
    expect(fileName).toMatch(/^santafe-log-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.csv$/);
    expect(mimeType).toBe('text/csv');
    expect(Buffer.from(base64, 'base64').toString('utf8')).toBe(
      buildTripCsv(points),
    );
  });

  it('reports an error when the native save bridge declines or throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      saveTripFile: () => false,
    });
    expect(await saveTripCsv([point(1000)])).toBe('error');

    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      saveTripFile: () => {
        throw new Error('bridge failure');
      },
    });
    expect(await saveTripCsv([point(1000)])).toBe('error');
    expect(warn).toHaveBeenCalled();
  });

  it('falls back to a file download when the native save bridge is unavailable', async () => {
    const clicked: string[] = [];
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:santafe',
      revokeObjectURL: () => undefined,
    });
    vi.stubGlobal('window', { setTimeout: () => 0 });
    vi.stubGlobal('document', {
      createElement: () => ({
        style: {},
        click: () => clicked.push('click'),
        remove: () => undefined,
      }),
      body: { appendChild: () => undefined },
    });

    expect(await saveTripCsv([point(1000)])).toBe('saved');
    expect(clicked).toEqual(['click']);
  });
});

describe('shareTripCsv', () => {
  afterEach(() => {
    delete (globalThis as { __SANTA_FE_NATIVE__?: unknown }).__SANTA_FE_NATIVE__;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns empty without opening the share sheet for no points', async () => {
    const shareTripFile = vi.fn(() => true);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      shareTripFile,
    });
    expect(await shareTripCsv([])).toBe('empty');
    expect(shareTripFile).not.toHaveBeenCalled();
  });

  it('passes the UTF-8 CSV as base64 to the Android share bridge', async () => {
    const shareTripFile = vi.fn(() => true);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      shareTripFile,
    });
    const points = [point(new Date(2026, 5, 10, 9, 5, 7).getTime())];

    expect(await shareTripCsv(points)).toBe('shared');
    expect(shareTripFile).toHaveBeenCalledTimes(1);
    const [fileName, mimeType, base64] = shareTripFile.mock.calls[0] as unknown as [
      string,
      string,
      string,
    ];
    expect(fileName).toMatch(/^santafe-log-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.csv$/);
    expect(mimeType).toBe('text/csv');
    expect(Buffer.from(base64, 'base64').toString('utf8')).toBe(
      buildTripCsv(points),
    );
  });

  it('reports an error when the native bridge declines or throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      shareTripFile: () => false,
    });
    expect(await shareTripCsv([point(1000)])).toBe('error');

    vi.stubGlobal('__SANTA_FE_NATIVE__', {
      connect: () => undefined,
      disconnect: () => undefined,
      write: () => undefined,
      readUntilPrompt: () => undefined,
      shareTripFile: () => {
        throw new Error('bridge failure');
      },
    });
    expect(await shareTripCsv([point(1000)])).toBe('error');
    expect(warn).toHaveBeenCalled();
  });

  it('returns cancelled when the web share sheet is dismissed', async () => {
    vi.stubGlobal('navigator', {
      share: () => Promise.reject(Object.assign(new Error('dismissed'), { name: 'AbortError' })),
      canShare: () => true,
    });
    expect(await shareTripCsv([point(1000)])).toBe('cancelled');
  });

  it('falls back to a file download when no native bridge or web share is available', async () => {
    const clicked: string[] = [];
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:santafe',
      revokeObjectURL: () => undefined,
    });
    vi.stubGlobal('window', { setTimeout: () => 0 });
    vi.stubGlobal('document', {
      createElement: () => ({
        style: {},
        click: () => clicked.push('click'),
        remove: () => undefined,
      }),
      body: { appendChild: () => undefined },
    });

    expect(await shareTripCsv([point(1000)])).toBe('saved');
    expect(clicked).toEqual(['click']);
  });
});
