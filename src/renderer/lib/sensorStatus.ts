import { extractMgDl, parseLibreTimestamp } from './history';

export const DEFAULT_SIGNAL_LOSS_MINUTES = 15;
export const MIN_SIGNAL_LOSS_MINUTES = 5;
export const MAX_SIGNAL_LOSS_MINUTES = 60;

const CLOCK_SKEW_GRACE_MS = 2 * 60 * 1000;

export interface ActiveSensorInfo {
  activationMs: number;
  warmupMinutes: number;
  warmupEndsAtMs: number;
  serialNumber?: string;
  productType?: number;
}

export type SensorDisplayState =
  | {
      kind: 'ok';
      valueMgDl: number;
      trendArrow: number;
      timestampMs: number;
      ageMs: number;
    }
  | {
      kind: 'warmup';
      remainingMinutes: number;
      remainingSeconds: number;
      endsAtMs: number;
      activationMs: number;
      warmupMinutes: number;
    }
  | {
      kind: 'signalLoss';
      ageMs: number;
      ageMinutes: number;
      lastTimestampMs: number;
    }
  | {
      kind: 'noSensor';
    };

export function clampSignalLossMinutes(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_SIGNAL_LOSS_MINUTES;
  return Math.max(
    MIN_SIGNAL_LOSS_MINUTES,
    Math.min(MAX_SIGNAL_LOSS_MINUTES, Math.round(n)),
  );
}

/**
 * Formats a minute duration cleanly for long signal outages:
 * - < 60m -> "15 min" / "15 dk"
 * - 60m..23h59m -> "2h 5m" / "2 sa 5 dk" (omits 0m)
 * - >= 24h -> "1d 3h" / "1 g 3 sa" (omits 0h)
 */
export function formatCompactDuration(
  totalMinutes: number,
  units: { d?: string; h?: string; m?: string } = {},
): string {
  const mins = Math.max(1, Math.floor(Number.isFinite(totalMinutes) ? totalMinutes : 1));
  const uDay = (units.d || 'd').trim();
  const uHour = (units.h || 'h').trim();
  const uMin = (units.m || 'min').trim();

  if (mins < 60) {
    return `${mins} ${uMin}`;
  }
  const minutesInDay = 24 * 60;
  if (mins < minutesInDay) {
    const hours = Math.floor(mins / 60);
    const remMin = mins % 60;
    return remMin > 0 ? `${hours} ${uHour} ${remMin} ${uMin}` : `${hours} ${uHour}`;
  }
  const days = Math.floor(mins / minutesInDay);
  const remHours = Math.floor((mins % minutesInDay) / 60);
  return remHours > 0 ? `${days} ${uDay} ${remHours} ${uHour}` : `${days} ${uDay}`;
}

function normalizeEpochMs(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // Epoch seconds (e.g. 1765800000) vs milliseconds (> 1e12)
  if (n >= 1_000_000_000_000) return Math.round(n);
  if (n >= 1_000_000_000) return Math.round(n * 1000);
  return null;
}

function normalizeWarmupMinutes(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 60;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 240) return 60;
  return Math.round(n);
}

export function extractActiveSensorInfo(
  connection: any,
  activeSensors?: any[] | null,
): ActiveSensorInfo | null {
  const candidates: any[] = [];

  if (Array.isArray(activeSensors)) {
    for (const entry of activeSensors) {
      if (entry && typeof entry === 'object') {
        if (entry.sensor && typeof entry.sensor === 'object') {
          candidates.push(entry.sensor);
        } else {
          candidates.push(entry);
        }
      }
    }
  }

  if (connection?.sensor && typeof connection.sensor === 'object') {
    candidates.push(connection.sensor);
  }

  let newest: ActiveSensorInfo | null = null;

  for (const s of candidates) {
    const activationMs = normalizeEpochMs(s?.a);
    if (activationMs === null) continue;
    const warmupMinutes = normalizeWarmupMinutes(s?.w);
    const warmupEndsAtMs = activationMs + warmupMinutes * 60_000;
    const info: ActiveSensorInfo = {
      activationMs,
      warmupMinutes,
      warmupEndsAtMs,
      serialNumber: typeof s?.sn === 'string' ? s.sn : undefined,
      productType: Number.isFinite(Number(s?.pt)) ? Number(s.pt) : undefined,
    };
    if (!newest || info.activationMs > newest.activationMs) {
      newest = info;
    }
  }

  return newest;
}

function normalizeTrendArrow(raw: unknown): number {
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n;
  return 3;
}

export function resolveSensorDisplayState(params: {
  connection: any;
  activeSensors?: any[] | null;
  nowMs?: number;
  signalLossMinutes?: number;
}): SensorDisplayState {
  const nowMs = params.nowMs ?? Date.now();
  const signalLossMin = clampSignalLossMinutes(params.signalLossMinutes);
  const signalLossMs = signalLossMin * 60_000;

  const measurement = params.connection?.glucoseMeasurement;
  const valueMgDl = extractMgDl(measurement);
  const readingTs = measurement
    ? parseLibreTimestamp(measurement?.FactoryTimestamp, measurement?.Timestamp)
    : null;

  const sensor = extractActiveSensorInfo(params.connection, params.activeSensors);

  if (sensor && sensor.warmupMinutes > 0) {
    const inWarmupWindow =
      nowMs >= sensor.activationMs - CLOCK_SKEW_GRACE_MS &&
      nowMs < sensor.warmupEndsAtMs;
    const hasPostActivationReading =
      valueMgDl !== null &&
      readingTs !== null &&
      readingTs >= sensor.activationMs + 60_000 &&
      nowMs - readingTs < signalLossMs;

    if (inWarmupWindow && !hasPostActivationReading) {
      const remainingMs = Math.max(0, sensor.warmupEndsAtMs - nowMs);
      const remainingSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      const remainingMinutes = Math.max(
        1,
        Math.min(sensor.warmupMinutes, Math.ceil(remainingMs / 60_000)),
      );
      return {
        kind: 'warmup',
        remainingMinutes,
        remainingSeconds,
        endsAtMs: sensor.warmupEndsAtMs,
        activationMs: sensor.activationMs,
        warmupMinutes: sensor.warmupMinutes,
      };
    }
  }

  if (valueMgDl !== null && readingTs !== null) {
    const ageMs = Math.max(0, nowMs - readingTs);
    if (ageMs < signalLossMs) {
      return {
        kind: 'ok',
        valueMgDl,
        trendArrow: normalizeTrendArrow(measurement?.TrendArrow),
        timestampMs: readingTs,
        ageMs,
      };
    }
    return {
      kind: 'signalLoss',
      ageMs,
      ageMinutes: Math.max(1, Math.floor(ageMs / 60_000)),
      lastTimestampMs: readingTs,
    };
  }

  return { kind: 'noSensor' };
}
