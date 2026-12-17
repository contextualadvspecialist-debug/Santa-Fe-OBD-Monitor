import type { StoredTrip, TripPoint } from '../types/tripCharts';

const DB_NAME = 'santafe_obd_trips';
const DB_VERSION = 1;
const STORE_NAME = 'trips';
const RECORD_KEY = 'lastTrip';
const MAX_STORED_POINTS = 14_400;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let memoryFallback: StoredTrip | null = null;
let operationQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = operationQueue.then(task, task);
  operationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function sanitizeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function sanitizeTripPoint(raw: unknown): TripPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const ts = sanitizeNumber(record.ts);
  if (ts === null) return null;
  return {
    ts,
    speed: sanitizeNumber(record.speed),
    rpm: sanitizeNumber(record.rpm),
    voltage: sanitizeNumber(record.voltage),
    coolant: sanitizeNumber(record.coolant),
    atf: sanitizeNumber(record.atf),
    gear: sanitizeNumber(record.gear),
  };
}

export function sanitizeStoredTrip(raw: unknown): StoredTrip | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' && record.id.length > 0 ? record.id : null;
  const dayKey =
    typeof record.dayKey === 'string' && record.dayKey.length > 0 ? record.dayKey : null;
  const startedAt = sanitizeNumber(record.startedAt);
  const endedAt = sanitizeNumber(record.endedAt);
  if (id === null || dayKey === null || startedAt === null || endedAt === null) {
    return null;
  }
  if (!Array.isArray(record.points)) return null;
  const points: TripPoint[] = [];
  for (const entry of record.points) {
    const point = sanitizeTripPoint(entry);
    if (point) points.push(point);
  }
  if (points.length === 0) return null;
  const limited =
    points.length > MAX_STORED_POINTS
      ? points.slice(points.length - MAX_STORED_POINTS)
      : points;
  return {
    version: 1,
    id,
    dayKey,
    startedAt,
    endedAt,
    points: limited,
  };
}

function readFromDb(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
      tx.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function writeToDb(db: IDBDatabase, trip: StoredTrip): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
      tx.objectStore(STORE_NAME).put(trip, RECORD_KEY);
    } catch {
      resolve(false);
    }
  });
}

function deleteFromDb(db: IDBDatabase): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
    } catch {
      resolve(false);
    }
  });
}

export async function loadLastTrip(): Promise<StoredTrip | null> {
  return enqueue(async () => {
    const db = await openDb();
    if (!db) return memoryFallback;
    const raw = await readFromDb(db);
    if (raw === undefined) return memoryFallback;
    const parsed = sanitizeStoredTrip(raw);
    if (parsed) {
      memoryFallback = parsed;
    }
    return parsed;
  });
}

export async function saveLastTrip(trip: StoredTrip): Promise<boolean> {
  const sanitized = sanitizeStoredTrip(trip);
  if (!sanitized) return false;
  return enqueue(async () => {
    memoryFallback = sanitized;
    const db = await openDb();
    if (!db) return true;
    const saved = await writeToDb(db, sanitized);
    return saved;
  });
}

export async function clearLastTrip(): Promise<boolean> {
  return enqueue(async () => {
    memoryFallback = null;
    const db = await openDb();
    if (!db) return true;
    const cleared = await deleteFromDb(db);
    return cleared;
  });
}
