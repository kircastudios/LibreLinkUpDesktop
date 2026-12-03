import { GlucoseReading } from './history';
import { getReportStrings, ReportLocaleStrings } from './reportI18n';

export type GlucoseUnit = 'mg/dL' | 'mmol/L';

export interface ReportThresholds {
  urgentLow: number;
  targetLow: number;
  targetHigh: number;
  urgentHigh: number;
}

export interface LiveSnapshot {
  valueMgDl: number;
  trendArrow: number;
  trendSymbol: string;
  trendLabel: string;
  timestampMs: number;
}

export interface DoctorReportInput {
  patientName: string;
  readings: GlucoseReading[];
  thresholds: ReportThresholds;
  days: number;
  fromMs: number;
  toMs: number;
  lang?: string;
  unit?: GlucoseUnit;
  timeZone?: string;
  generatedAtMs?: number;
  liveSnapshot?: LiveSnapshot | null;
  localOnlyWarning?: boolean;
}

export interface TimeWeightedStats {
  count: number;
  totalWeightMs: number;
  mean: number;
  gmi: number;
  gmiMmolMol: number;
  sd: number;
  cv: number;
  isStableCv: boolean;
  periodCoveragePct: number;
  observedCoveragePct: number;
  observedDays: number;
  minReading: GlucoseReading | null;
  maxReading: GlucoseReading | null;
  pctVeryLow: number;
  pctLow: number;
  pctNormal: number;
  pctHigh: number;
  pctVeryHigh: number;
  stdPctBelow54: number;
  stdPctBelow70: number;
  stdPct70to180: number;
  stdPct181to250: number;
  stdPctAbove250: number;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
const displayFormatterCache = new Map<string, Intl.DateTimeFormat>();
const tzDayOffsetCache = new Map<string, Map<number, number | null>>();
const utcDayKeyCache = new Map<
  number,
  { year: string; month: string; day: string; dayKey: string }
>();

function getCachedFormatter(
  cacheKey: string,
  bcp47: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  let fmt = displayFormatterCache.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(bcp47, options);
    if (displayFormatterCache.size > 200) displayFormatterCache.clear();
    displayFormatterCache.set(cacheKey, fmt);
  }
  return fmt;
}

export interface ZonedParts {
  year: string;
  month: string;
  day: string;
  dayKey: string;
  hour: number;
  minute: number;
}

export function detectSystemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function normalizeTimeZone(tz?: string | null): string {
  const candidate = (tz || '').trim() || detectSystemTimeZone();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(0);
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function normalizeUnit(unit?: string | null): GlucoseUnit {
  return (unit || '').trim().toLowerCase() === 'mmol/l' ? 'mmol/L' : 'mg/dL';
}

export function formatGlucose(mgdl: number, unit: GlucoseUnit): string {
  if (unit === 'mmol/L') {
    return (mgdl / 18.0182).toFixed(1);
  }
  return String(Math.round(mgdl));
}

export function formatSecondaryGlucose(mgdl: number, unit: GlucoseUnit): string {
  if (unit === 'mmol/L') {
    return `${Math.round(mgdl)} mg/dL`;
  }
  return `${(mgdl / 18.0182).toFixed(1)} mmol/L`;
}

function formatBandBelowMax(
  mgdl: number,
  unit: GlucoseUnit,
  minFloorMgdl?: number,
): string {
  if (unit === 'mmol/L') {
    const upper = Math.max(0, Number(formatGlucose(mgdl, 'mmol/L')) - 0.1);
    const floor =
      minFloorMgdl !== undefined
        ? Number(formatGlucose(minFloorMgdl, 'mmol/L'))
        : 0;
    return Math.max(floor, upper).toFixed(1);
  }
  const upper = Math.round(mgdl) - 1;
  const floor = minFloorMgdl !== undefined ? Math.round(minFloorMgdl) : 0;
  return String(Math.max(floor, upper));
}

function formatBandAboveMin(
  mgdl: number,
  unit: GlucoseUnit,
  maxCeilMgdl?: number,
): string {
  if (unit === 'mmol/L') {
    const lower = Number(formatGlucose(mgdl, 'mmol/L')) + 0.1;
    const ceil =
      maxCeilMgdl !== undefined
        ? Number(formatGlucose(maxCeilMgdl, 'mmol/L'))
        : Infinity;
    return Math.min(ceil, lower).toFixed(1);
  }
  const lower = Math.round(mgdl) + 1;
  const ceil =
    maxCeilMgdl !== undefined ? Math.round(maxCeilMgdl) : Infinity;
  return String(Math.min(ceil, lower));
}

function ltr(innerHtml: string): string {
  return `<bdi dir="ltr">${innerHtml}</bdi>`;
}

export function getTrendMeta(
  arrow?: number | null,
  lang?: string | null,
): { arrow: number; symbol: string; label: string } {
  const s = getReportStrings(lang);
  switch (arrow) {
    case 1:
      return { arrow: 1, symbol: '↓', label: s.trends[1] };
    case 2:
      return { arrow: 2, symbol: '↘', label: s.trends[2] };
    case 4:
      return { arrow: 4, symbol: '↗', label: s.trends[4] };
    case 5:
      return { arrow: 5, symbol: '↑', label: s.trends[5] };
    default:
      return { arrow: 3, symbol: '→', label: s.trends[3] };
  }
}

function getExactZonedParts(
  tsMs: number,
  fmt: Intl.DateTimeFormat,
): ZonedParts & {
  second: number;
  yearNum: number;
  monthNum: number;
  dayNum: number;
} {
  const parts = fmt.formatToParts(new Date(tsMs));
  let year = '1970';
  let month = '01';
  let day = '01';
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = p.value;
    else if (p.type === 'month') month = p.value;
    else if (p.type === 'day') day = p.value;
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  return {
    year,
    month,
    day,
    dayKey: `${year}-${month}-${day}`,
    hour,
    minute,
    second,
    yearNum: Number(year),
    monthNum: Number(month),
    dayNum: Number(day),
  };
}

export function createZonedResolver(
  timeZone: string,
): (tsMs: number) => ZonedParts {
  let fmt = partsFormatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    if (partsFormatterCache.size > 64) partsFormatterCache.clear();
    partsFormatterCache.set(timeZone, fmt);
  }

  const computeOffsetMs = (tsMs: number): number => {
    const truncated = Math.floor(tsMs / 1000) * 1000;
    const zp = getExactZonedParts(truncated, fmt!);
    const localAsUtc = Date.UTC(
      zp.yearNum,
      zp.monthNum - 1,
      zp.dayNum,
      zp.hour,
      zp.minute,
      zp.second,
    );
    return localAsUtc - truncated;
  };

  let dayOffsetCache = tzDayOffsetCache.get(timeZone);
  if (!dayOffsetCache) {
    dayOffsetCache = new Map<number, number | null>();
    if (tzDayOffsetCache.size > 64) tzDayOffsetCache.clear();
    tzDayOffsetCache.set(timeZone, dayOffsetCache);
  } else if (dayOffsetCache.size > 500) {
    dayOffsetCache.clear();
  }

  return (tsMs: number): ZonedParts => {
    const utcDay = Math.floor(tsMs / 86400_000);
    let offsetMs = dayOffsetCache!.get(utcDay);
    if (offsetMs === undefined) {
      const t0 = utcDay * 86400_000;
      const o0 = computeOffsetMs(t0);
      const oMid = computeOffsetMs(t0 + 43200_000);
      const oEnd = computeOffsetMs(t0 + 86399_000);
      offsetMs = o0 === oMid && oMid === oEnd ? o0 : null;
      dayOffsetCache!.set(utcDay, offsetMs);
    }

    if (offsetMs === null) {
      return getExactZonedParts(tsMs, fmt!);
    }

    const shifted = tsMs + offsetMs;
    const localDay = Math.floor(shifted / 86400_000);
    let dk = utcDayKeyCache.get(localDay);
    if (!dk) {
      const d = new Date(localDay * 86400_000);
      const year = String(d.getUTCFullYear());
      const month = pad2(d.getUTCMonth() + 1);
      const day = pad2(d.getUTCDate());
      dk = { year, month, day, dayKey: `${year}-${month}-${day}` };
      if (utcDayKeyCache.size > 1000) utcDayKeyCache.clear();
      utcDayKeyCache.set(localDay, dk);
    }
    const msInDay = ((shifted % 86400_000) + 86400_000) % 86400_000;
    const totalMinutes = Math.floor(msInDay / 60_000);
    return {
      year: dk.year,
      month: dk.month,
      day: dk.day,
      dayKey: dk.dayKey,
      hour: Math.floor(totalMinutes / 60),
      minute: totalMinutes % 60,
    };
  };
}

const BIDI_CONTROLS_RX = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function formatZonedDate(
  tsMs: number,
  timeZone: string,
  bcp47 = 'en-US',
): string {
  const fmt = getCachedFormatter(`d|${bcp47}|${timeZone}`, bcp47, {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date(tsMs)).replace(BIDI_CONTROLS_RX, '');
}

export function formatZonedDateWithDay(
  tsMs: number,
  timeZone: string,
  bcp47 = 'en-US',
  longDay = false,
): string {
  const fmt = getCachedFormatter(
    `dw|${longDay ? 'L' : 'S'}|${bcp47}|${timeZone}`,
    bcp47,
    {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: longDay ? 'long' : 'short',
    },
  );
  return fmt.format(new Date(tsMs)).replace(BIDI_CONTROLS_RX, '');
}

export function formatZonedTime(
  tsMs: number,
  timeZone: string,
  bcp47 = 'en-US',
): string {
  const fmt = getCachedFormatter(`t|${bcp47}|${timeZone}`, bcp47, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return fmt.format(new Date(tsMs)).replace(BIDI_CONTROLS_RX, '');
}

export function formatZonedDateTime(
  tsMs: number,
  timeZone: string,
  bcp47 = 'en-US',
): string {
  return `${formatZonedDate(tsMs, timeZone, bcp47)} ${formatZonedTime(tsMs, timeZone, bcp47)}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function formatHoursPerDay(pct: number, s: ReportLocaleStrings): string {
  const totalMin = Math.round((pct / 100) * 1440);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h} ${s.hrShort} ${m} ${s.minShort}${s.perDay}`;
  if (h > 0) return `${h} ${s.hrShort}${s.perDay}`;
  return `${m} ${s.minShort}${s.perDay}`;
}

export function computeVoronoiWeights(sorted: GlucoseReading[]): number[] {
  const n = sorted.length;
  if (n === 0) return [];
  if (n === 1) return [15 * 60 * 1000];

  const HALF_CAP_MS = 10 * 60 * 1000;
  const weights = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    let left: number;
    let right: number;
    if (i === 0) {
      right = Math.min(
        Math.max(0, (sorted[1].timestampMs - sorted[0].timestampMs) / 2),
        HALF_CAP_MS,
      );
      left = right;
    } else if (i === n - 1) {
      left = Math.min(
        Math.max(0, (sorted[n - 1].timestampMs - sorted[n - 2].timestampMs) / 2),
        HALF_CAP_MS,
      );
      right = left;
    } else {
      left = Math.min(
        Math.max(0, (sorted[i].timestampMs - sorted[i - 1].timestampMs) / 2),
        HALF_CAP_MS,
      );
      right = Math.min(
        Math.max(0, (sorted[i + 1].timestampMs - sorted[i].timestampMs) / 2),
        HALF_CAP_MS,
      );
    }
    const w = left + right;
    weights[i] = w > 0 ? w : 60_000;
  }
  return weights;
}

export function computeTimeWeightedStats(
  sorted: GlucoseReading[],
  t: ReportThresholds,
  fromMs: number,
  toMs: number,
  precomputedWeights?: number[],
): TimeWeightedStats {
  const count = sorted.length;
  if (count === 0) {
    return {
      count: 0,
      totalWeightMs: 0,
      mean: 0,
      gmi: 0,
      gmiMmolMol: 0,
      sd: 0,
      cv: 0,
      isStableCv: true,
      periodCoveragePct: 0,
      observedCoveragePct: 0,
      observedDays: 0,
      minReading: null,
      maxReading: null,
      pctVeryLow: 0,
      pctLow: 0,
      pctNormal: 0,
      pctHigh: 0,
      pctVeryHigh: 0,
      stdPctBelow54: 0,
      stdPctBelow70: 0,
      stdPct70to180: 0,
      stdPct181to250: 0,
      stdPctAbove250: 0,
    };
  }

  const weights =
    precomputedWeights && precomputedWeights.length === count
      ? precomputedWeights
      : computeVoronoiWeights(sorted);
  let totalWeightMs = 0;
  let weightedSum = 0;
  let minReading: GlucoseReading | null = null;
  let maxReading: GlucoseReading | null = null;

  let wVeryLow = 0;
  let wLow = 0;
  let wNormal = 0;
  let wHigh = 0;
  let wVeryHigh = 0;

  let stdBelow54 = 0;
  let stdBelow70 = 0;
  let std70to180 = 0;
  let std181to250 = 0;
  let stdAbove250 = 0;

  for (let i = 0; i < count; i++) {
    const r = sorted[i];
    const w = weights[i];
    totalWeightMs += w;
    weightedSum += r.valueMgDl * w;

    if (!minReading || r.valueMgDl < minReading.valueMgDl) minReading = r;
    if (!maxReading || r.valueMgDl > maxReading.valueMgDl) maxReading = r;

    if (r.valueMgDl < t.urgentLow) wVeryLow += w;
    else if (r.valueMgDl < t.targetLow) wLow += w;
    else if (r.valueMgDl <= t.targetHigh) wNormal += w;
    else if (r.valueMgDl <= t.urgentHigh) wHigh += w;
    else wVeryHigh += w;

    if (r.valueMgDl < 54) stdBelow54 += w;
    if (r.valueMgDl < 70) stdBelow70 += w;
    else if (r.valueMgDl <= 180) std70to180 += w;
    else if (r.valueMgDl <= 250) std181to250 += w;
    else stdAbove250 += w;
  }

  const mean = weightedSum / totalWeightMs;
  const gmi = 3.31 + 0.02392 * mean;
  const gmiMmolMol = Math.round(12.71 + 0.26117 * mean);

  let weightedVar = 0;
  for (let i = 0; i < count; i++) {
    const diff = sorted[i].valueMgDl - mean;
    weightedVar += weights[i] * diff * diff;
  }
  const sd = Math.sqrt(weightedVar / totalWeightMs);
  const cv = mean > 0 ? (sd / mean) * 100 : 0;

  const pct = (w: number) => (totalWeightMs > 0 ? (w / totalWeightMs) * 100 : 0);
  const periodMs = Math.max(1, toMs - fromMs);
  const observedSpanMs = Math.max(
    15 * 60_000,
    sorted[count - 1].timestampMs - sorted[0].timestampMs + 15 * 60_000,
  );

  return {
    count,
    totalWeightMs,
    mean,
    gmi,
    gmiMmolMol,
    sd,
    cv,
    isStableCv: cv <= 36,
    periodCoveragePct: Math.min(100, (totalWeightMs / periodMs) * 100),
    observedCoveragePct: Math.min(100, (totalWeightMs / observedSpanMs) * 100),
    observedDays: observedSpanMs / 86400_000,
    minReading,
    maxReading,
    pctVeryLow: pct(wVeryLow),
    pctLow: pct(wLow),
    pctNormal: pct(wNormal),
    pctHigh: pct(wHigh),
    pctVeryHigh: pct(wVeryHigh),
    stdPctBelow54: pct(stdBelow54),
    stdPctBelow70: pct(stdBelow70),
    stdPct70to180: pct(std70to180),
    stdPct181to250: pct(std181to250),
    stdPctAbove250: pct(stdAbove250),
  };
}

function getCellClass(val: number | null, t: ReportThresholds): string {
  if (val === null) return 'cell-empty';
  if (val < t.urgentLow) return 'cell-ulow';
  if (val < t.targetLow) return 'cell-low';
  if (val > t.urgentHigh) return 'cell-uhigh';
  if (val > t.targetHigh) return 'cell-high';
  return 'cell-normal';
}

export type EpisodeCode = 'ulow' | 'low' | 'high' | 'uhigh';

export interface AlertEpisode {
  code: EpisodeCode;
  label: string;
  badgeClass: string;
  isLow: boolean;
  isNight: boolean;
  startMs: number;
  endMs: number;
  extremeVal: number;
  count: number;
}

function classifyCode(v: number, t: ReportThresholds): EpisodeCode | null {
  if (v < t.urgentLow) return 'ulow';
  if (v < t.targetLow) return 'low';
  if (v > t.urgentHigh) return 'uhigh';
  if (v > t.targetHigh) return 'high';
  return null;
}

export function extractEpisodes(
  readings: GlucoseReading[],
  zoned: ZonedParts[],
  t: ReportThresholds,
  s: ReportLocaleStrings,
): AlertEpisode[] {
  const episodes: AlertEpisode[] = [];
  let current: AlertEpisode | null = null;
  const MAX_GAP_MS = 35 * 60 * 1000;

  const labelMap: Record<EpisodeCode, string> = {
    ulow: s.urgentLow,
    low: s.low,
    high: s.high,
    uhigh: s.urgentHigh,
  };
  const badgeMap: Record<EpisodeCode, string> = {
    ulow: 'badge-ulow',
    low: 'badge-low',
    high: 'badge-high',
    uhigh: 'badge-uhigh',
  };

  for (let i = 0; i < readings.length; i++) {
    const r = readings[i];
    const code = classifyCode(r.valueMgDl, t);
    if (!code) {
      if (current) {
        episodes.push(current);
        current = null;
      }
      continue;
    }

    const isLow = code === 'low' || code === 'ulow';
    const hr = zoned[i].hour;
    const isNight = hr >= 0 && hr < 6;

    if (
      current &&
      current.isLow === isLow &&
      r.timestampMs - current.endMs <= MAX_GAP_MS
    ) {
      current.endMs = r.timestampMs;
      current.count += 1;
      current.isNight = current.isNight || isNight;
      current.extremeVal = isLow
        ? Math.min(current.extremeVal, r.valueMgDl)
        : Math.max(current.extremeVal, r.valueMgDl);
      if (
        (isLow && code === 'ulow' && current.code !== 'ulow') ||
        (!isLow && code === 'uhigh' && current.code !== 'uhigh')
      ) {
        current.code = code;
        current.label = labelMap[code];
        current.badgeClass = badgeMap[code];
      }
    } else {
      if (current) episodes.push(current);
      current = {
        code,
        label: labelMap[code],
        badgeClass: badgeMap[code],
        isLow,
        isNight,
        startMs: r.timestampMs,
        endMs: r.timestampMs,
        extremeVal: r.valueMgDl,
        count: 1,
      };
    }
  }
  if (current) episodes.push(current);
  return episodes.reverse();
}

function buildAgpSvg(
  readings: GlucoseReading[],
  zoned: ZonedParts[],
  crossDaySlots: number[][],
  useMultiDayAgp: boolean,
  maxObservedReading: number,
  t: ReportThresholds,
  unit: GlucoseUnit,
  s: ReportLocaleStrings,
): string {
  const W = 760;
  const H = 250;
  const padL = 46;
  const padR = 16;
  const padT = 24;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxObserved = Math.max(t.urgentHigh + 20, maxObservedReading);
  const yMin = 30;
  const yMax = Math.max(340, Math.ceil(maxObserved / 20) * 20);
  const yOf = (val: number) =>
    padT +
    plotH -
    ((Math.min(Math.max(val, yMin), yMax) - yMin) / (yMax - yMin)) * plotH;
  const xOfMinute = (minOfDay: number) => padL + (minOfDay / 1440) * plotW;

  const bandTop = yOf(t.targetHigh);
  const bandBottom = yOf(t.targetLow);

  const prioritySet = new Set<number>([
    t.urgentLow,
    t.targetLow,
    t.targetHigh,
    t.urgentHigh,
  ]);
  const refVals = [54, 70, 120, 180, 240, 300, 350];
  const yGridSet = new Set<number>(prioritySet);
  if (
    t.targetHigh !== 180 &&
    Math.abs(180 - t.targetHigh) >= 18 &&
    Math.abs(180 - t.urgentHigh) >= 18
  ) {
    yGridSet.add(180);
  }
  for (const rv of refVals) {
    let tooClose = false;
    for (const pv of prioritySet) {
      if (Math.abs(rv - pv) < 18) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) yGridSet.add(rv);
  }
  const yGridVals = Array.from(yGridSet)
    .filter((v) => v <= yMax && v >= yMin)
    .sort((a, b) => a - b);

  const labelOrder = [...yGridVals].sort((a, b) => {
    const pa = prioritySet.has(a) ? 0 : 1;
    const pb = prioritySet.has(b) ? 0 : 1;
    return pa !== pb ? pa - pb : b - a;
  });
  const drawnLabelYs: number[] = [];
  const labeledVals = new Set<number>();
  for (const val of labelOrder) {
    const y = yOf(val);
    const minGap = prioritySet.has(val) ? 8.8 : 11.5;
    if (drawnLabelYs.every((prevY) => Math.abs(y - prevY) >= minGap)) {
      drawnLabelYs.push(y);
      labeledVals.add(val);
    }
  }

  let dataLayers = '';

  if (!useMultiDayAgp) {
    const pts = readings.map((r, idx) => {
      const zp = zoned[idx];
      const m = zp.hour * 60 + zp.minute;
      return {
        x: xOfMinute(m),
        y: yOf(r.valueMgDl),
        v: r.valueMgDl,
        ts: r.timestampMs,
        minuteOfDay: m,
      };
    });

    const segments: typeof pts[] = [];
    let seg: typeof pts = [];
    for (const p of pts) {
      if (seg.length > 0) {
        const prev = seg[seg.length - 1];
        if (
          p.ts - prev.ts > 45 * 60_000 ||
          p.minuteOfDay < prev.minuteOfDay
        ) {
          segments.push(seg);
          seg = [];
        }
      }
      seg.push(p);
    }
    if (seg.length > 0) segments.push(seg);

    const lines = segments
      .map((segPts) =>
        segPts.length >= 2
          ? `<polyline fill="none" stroke="#1e3a8a" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${segPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" />`
          : `<circle cx="${segPts[0].x.toFixed(1)}" cy="${segPts[0].y.toFixed(1)}" r="3.5" fill="#1e3a8a" />`,
      )
      .join('');

    const dots = pts
      .filter((p) => p.v < t.targetLow || p.v > t.targetHigh)
      .map((p) => {
        const fill =
          p.v < t.urgentLow
            ? '#b91c1c'
            : p.v < t.targetLow
              ? '#ef4444'
              : p.v > t.urgentHigh
                ? '#ea580c'
                : '#d97706';
        return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="${fill}" stroke="#ffffff" stroke-width="0.9" />`;
      })
      .join('');

    dataLayers = `${lines}${dots}`;
  } else {
    type AgpPt = {
      slot: number;
      x: number;
      p10: number;
      p25: number;
      p50: number;
      p75: number;
      p90: number;
    };
    const pts: AgpPt[] = [];
    for (let i = 0; i < 48; i++) {
      if (crossDaySlots[i].length === 0) continue;
      const sorted = [...crossDaySlots[i]].sort((a, b) => a - b);
      pts.push({
        slot: i,
        x: xOfMinute(i * 30 + 15),
        p10: percentile(sorted, 0.1),
        p25: percentile(sorted, 0.25),
        p50: percentile(sorted, 0.5),
        p75: percentile(sorted, 0.75),
        p90: percentile(sorted, 0.9),
      });
    }

    const segments: AgpPt[][] = [];
    let seg: AgpPt[] = [];
    for (const p of pts) {
      if (seg.length > 0 && p.slot - seg[seg.length - 1].slot > 4) {
        segments.push(seg);
        seg = [];
      }
      seg.push(p);
    }
    if (seg.length > 0) segments.push(seg);

    dataLayers = segments
      .map((segPts) => {
        if (segPts.length === 1) {
          const p = segPts[0];
          return `<circle cx="${p.x.toFixed(1)}" cy="${yOf(p.p50).toFixed(1)}" r="4" fill="#1e3a8a" />`;
        }
        const outerUpper = segPts.map((p) => `${p.x.toFixed(1)},${yOf(p.p90).toFixed(1)}`);
        const outerLower = [...segPts].reverse().map((p) => `${p.x.toFixed(1)},${yOf(p.p10).toFixed(1)}`);
        const iqrUpper = segPts.map((p) => `${p.x.toFixed(1)},${yOf(p.p75).toFixed(1)}`);
        const iqrLower = [...segPts].reverse().map((p) => `${p.x.toFixed(1)},${yOf(p.p25).toFixed(1)}`);
        const median = segPts.map((p) => `${p.x.toFixed(1)},${yOf(p.p50).toFixed(1)}`).join(' ');
        return `
          <polygon points="${outerUpper.concat(outerLower).join(' ')}" fill="rgba(59, 130, 246, 0.14)" />
          <polygon points="${iqrUpper.concat(iqrLower).join(' ')}" fill="rgba(37, 99, 235, 0.28)" />
          <polyline fill="none" stroke="#1e3a8a" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${median}" />
        `;
      })
      .join('');
  }

  const xTicks = [0, 3, 6, 9, 12, 15, 18, 21, 24];
  const phases = [
    { label: s.phaseNight, x0: 0, x1: 6, bg: 'rgba(15, 23, 42, 0.035)' },
    { label: s.phaseMorning, x0: 6, x1: 12, bg: 'transparent' },
    { label: s.phaseAfternoon, x0: 12, x1: 18, bg: 'transparent' },
    { label: s.phaseEvening, x0: 18, x1: 24, bg: 'rgba(15, 23, 42, 0.02)' },
  ];

  return `
  <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:'Segoe UI',Arial,sans-serif;" direction="ltr">
    ${phases
      .map((ph) => {
        const rx = padL + (ph.x0 / 24) * plotW;
        const rw = ((ph.x1 - ph.x0) / 24) * plotW;
        const cx = rx + rw / 2;
        return `
          <rect x="${rx.toFixed(1)}" y="${padT}" width="${rw.toFixed(1)}" height="${plotH}" fill="${ph.bg}" />
          <text x="${cx.toFixed(1)}" y="14" text-anchor="middle" font-size="9.5" fill="#475569" font-weight="600">${escapeHtml(ph.label)}</text>
        `;
      })
      .join('')}
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="#cbd5e1" />
    <rect x="${padL}" y="${bandTop.toFixed(1)}" width="${plotW}" height="${Math.max(1, bandBottom - bandTop).toFixed(1)}" fill="rgba(34, 197, 94, 0.12)" />
    ${yGridVals
      .map((val) => {
        const y = yOf(val).toFixed(1);
        const isTarget = val === t.targetLow || val === t.targetHigh;
        const isUrgent = val === t.urgentLow || val === t.urgentHigh;
        const isStd180 = val === 180 && t.targetHigh !== 180;
        const stroke = isTarget
          ? '#16a34a'
          : isUrgent
            ? '#ef4444'
            : isStd180
              ? '#0f766e'
              : '#e2e8f0';
        const dash = isTarget || isUrgent ? '4,3' : isStd180 ? '2,4' : '2,3';
        const labelSvg = labeledVals.has(val)
          ? `<text x="${padL - 6}" y="${Number(y) + 3}" text-anchor="end" font-size="10" fill="${isTarget ? '#15803d' : isUrgent ? '#b91c1c' : '#64748b'}" font-weight="${isTarget ? '700' : '400'}">${formatGlucose(val, unit)}</text>`
          : '';
        return `
          <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${stroke}" stroke-width="${isTarget ? 1.3 : 0.85}" stroke-dasharray="${dash}" />
          ${labelSvg}
        `;
      })
      .join('')}
    ${xTicks
      .map((hr) => {
        const x = (padL + (hr / 24) * plotW).toFixed(1);
        return `
          <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="${hr % 6 === 0 ? 1 : 0.6}" />
          <text x="${x}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#475569">${pad2(hr)}:00</text>
        `;
      })
      .join('')}
    ${dataLayers}
    <text x="${W - padR - 5}" y="${(bandTop + 12).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#15803d" font-weight="700" paint-order="stroke" stroke="rgba(255,255,255,0.92)" stroke-width="3" stroke-linejoin="round">${escapeHtml(s.targetRangeSvgLabel)} (${formatGlucose(t.targetLow, unit)}–${formatGlucose(t.targetHigh, unit)} ${unit})</text>
    ${
      t.targetHigh !== 180 && 180 <= yMax && Math.abs(yOf(180) - bandTop) >= 16
        ? `<text x="${W - padR - 5}" y="${(yOf(180) - 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#0f766e" font-weight="600" paint-order="stroke" stroke="rgba(255,255,255,0.92)" stroke-width="2.8" stroke-linejoin="round">${escapeHtml(s.stdUpperSvgLabel)} (${formatGlucose(180, unit)})</text>`
        : ''
    }
  </svg>`;
}

interface ZonedReading {
  r: GlucoseReading;
  minuteOfDay: number;
}

function buildDailyMiniCurveSvg(
  dayReadings: ZonedReading[],
  t: ReportThresholds,
  unit: GlucoseUnit,
): string {
  const W = 350;
  const H = 88;
  const padL = 34;
  const padR = 8;
  const padT = 8;
  const padB = 18;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yMin = 35;
  let yMax = Math.max(320, Math.ceil((t.targetHigh + 20) / 20) * 20);
  for (let i = 0; i < dayReadings.length; i++) {
    const ceilVal = Math.ceil(dayReadings[i].r.valueMgDl / 20) * 20;
    if (ceilVal > yMax) yMax = ceilVal;
  }
  const yOf = (val: number) =>
    padT +
    plotH -
    ((Math.min(Math.max(val, yMin), yMax) - yMin) / (yMax - yMin)) * plotH;
  const xOfMin = (mins: number) => padL + (mins / 1440) * plotW;

  const bandTop = yOf(t.targetHigh);
  const bandBottom = yOf(t.targetLow);

  const segments: ZonedReading[][] = [];
  let seg: ZonedReading[] = [];
  for (const item of dayReadings) {
    if (seg.length > 0) {
      const prev = seg[seg.length - 1];
      if (
        item.r.timestampMs - prev.r.timestampMs > 45 * 60_000 ||
        item.minuteOfDay < prev.minuteOfDay
      ) {
        segments.push(seg);
        seg = [];
      }
    }
    seg.push(item);
  }
  if (seg.length > 0) segments.push(seg);

  const lines = segments
    .map((segPts) =>
      segPts.length >= 2
        ? `<polyline fill="none" stroke="#1e3a8a" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${segPts.map((item) => `${xOfMin(item.minuteOfDay).toFixed(1)},${yOf(item.r.valueMgDl).toFixed(1)}`).join(' ')}" />`
        : `<circle cx="${xOfMin(segPts[0].minuteOfDay).toFixed(1)}" cy="${yOf(segPts[0].r.valueMgDl).toFixed(1)}" r="2.5" fill="#1e3a8a" />`,
    )
    .join('');

  const outDots = dayReadings
    .filter((item) => item.r.valueMgDl < t.targetLow || item.r.valueMgDl > t.targetHigh)
    .map((item) => {
      const v = item.r.valueMgDl;
      const fill =
        v < t.urgentLow
          ? '#b91c1c'
          : v < t.targetLow
            ? '#ef4444'
            : v > t.urgentHigh
              ? '#ea580c'
              : '#d97706';
      return `<circle cx="${xOfMin(item.minuteOfDay).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.4" fill="${fill}" />`;
    })
    .join('');

  return `
  <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg" style="display:block;font-family:'Segoe UI',Arial,sans-serif;" direction="ltr">
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#e2e8f0" />
    <rect x="${padL}" y="${bandTop.toFixed(1)}" width="${plotW}" height="${Math.max(1, bandBottom - bandTop).toFixed(1)}" fill="rgba(34, 197, 94, 0.13)" />
    <line x1="${padL}" y1="${bandTop.toFixed(1)}" x2="${W - padR}" y2="${bandTop.toFixed(1)}" stroke="#16a34a" stroke-width="0.8" stroke-dasharray="3,2" />
    <line x1="${padL}" y1="${bandBottom.toFixed(1)}" x2="${W - padR}" y2="${bandBottom.toFixed(1)}" stroke="#16a34a" stroke-width="0.8" stroke-dasharray="3,2" />
    <text x="${padL - 4}" y="${(bandTop + 3).toFixed(1)}" text-anchor="end" font-size="8" fill="#15803d">${formatGlucose(t.targetHigh, unit)}</text>
    ${Math.abs(bandBottom - bandTop) >= 10 ? `<text x="${padL - 4}" y="${(bandBottom + 3).toFixed(1)}" text-anchor="end" font-size="8" fill="#15803d">${formatGlucose(t.targetLow, unit)}</text>` : ''}
    ${[0, 6, 12, 18, 24]
      .map((hr) => {
        const x = (padL + (hr / 24) * plotW).toFixed(1);
        return `
          <line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#f1f5f9" stroke-width="0.8" />
          <text x="${x}" y="${H - 4}" text-anchor="middle" font-size="8" fill="#64748b">${pad2(hr)}</text>
        `;
      })
      .join('')}
    ${lines}
    ${outDots}
  </svg>`;
}

export function generateDoctorReportHtml(input: DoctorReportInput): string {
  const s = getReportStrings(input.lang);
  const unit = normalizeUnit(input.unit);
  const timeZone = normalizeTimeZone(input.timeZone);
  const { patientName, thresholds: t, days, fromMs, toMs } = input;
  const displayPatient = patientName.trim() || s.defaultPatient;
  const generatedAt = input.generatedAtMs ?? Date.now();

  const sorted: GlucoseReading[] = [];
  let isAlreadySorted = true;
  let prevTs = -Infinity;
  for (let i = 0; i < input.readings.length; i++) {
    const r = input.readings[i];
    if (
      Number.isFinite(r.valueMgDl) &&
      r.valueMgDl > 0 &&
      r.timestampMs >= fromMs &&
      r.timestampMs <= toMs
    ) {
      if (r.timestampMs < prevTs) isAlreadySorted = false;
      prevTs = r.timestampMs;
      sorted.push(r);
    }
  }
  if (!isAlreadySorted) {
    sorted.sort((a, b) => a.timestampMs - b.timestampMs);
  }

  const weights = computeVoronoiWeights(sorted);
  const stats = computeTimeWeightedStats(sorted, t, fromMs, toMs, weights);
  const resolveZoned = createZonedResolver(timeZone);
  const zonedParts = new Array<ZonedParts>(sorted.length);
  const newestTs =
    sorted.length > 0 ? sorted[sorted.length - 1].timestampMs : toMs;
  const miniCurveCutoffMs = newestTs - 15 * 86400_000;

  interface DayBucket {
    dayKey: string;
    dateLabel: string;
    fullDateLabel: string;
    slotSum: number[];
    slotW: number[];
    agpSum: Float64Array;
    agpCnt: Uint16Array;
    allSum: number;
    allW: number;
    inRangeW: number;
    zonedReadings: ZonedReading[];
    minVal: number;
    maxVal: number;
  }

  const dayMap = new Map<string, DayBucket>();
  const globalSlotSum = [0, 0, 0, 0, 0, 0, 0];
  const globalSlotW = [0, 0, 0, 0, 0, 0, 0];
  let nightW = 0;
  let nightSum = 0;
  let nightInRangeW = 0;
  let dayW = 0;
  let daySum = 0;
  let dayInRangeW = 0;

  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const w = weights[i];
    const v = r.valueMgDl;
    const vw = v * w;
    const zp = resolveZoned(r.timestampMs);
    zonedParts[i] = zp;
    const key = zp.dayKey;
    let b = dayMap.get(key);
    if (!b) {
      b = {
        dayKey: key,
        dateLabel: formatZonedDateWithDay(r.timestampMs, timeZone, s.bcp47, false),
        fullDateLabel: formatZonedDateWithDay(r.timestampMs, timeZone, s.bcp47, true),
        slotSum: [0, 0, 0, 0, 0, 0, 0],
        slotW: [0, 0, 0, 0, 0, 0, 0],
        agpSum: new Float64Array(48),
        agpCnt: new Uint16Array(48),
        allSum: 0,
        allW: 0,
        inRangeW: 0,
        zonedReadings: [],
        minVal: v,
        maxVal: v,
      };
      dayMap.set(key, b);
    } else {
      if (v < b.minVal) b.minVal = v;
      if (v > b.maxVal) b.maxVal = v;
    }

    const hr = zp.hour;
    const slotIdx = hr < 6 ? 0 : Math.min(6, ((hr - 6) / 3 | 0) + 1);
    b.slotSum[slotIdx] += vw;
    b.slotW[slotIdx] += w;
    globalSlotSum[slotIdx] += vw;
    globalSlotW[slotIdx] += w;

    const agpSlot = hr * 2 + (zp.minute >= 30 ? 1 : 0);
    b.agpSum[agpSlot] += v;
    b.agpCnt[agpSlot] += 1;

    b.allSum += vw;
    b.allW += w;
    const inTarget = v >= t.targetLow && v <= t.targetHigh;
    if (inTarget) b.inRangeW += w;

    if (r.timestampMs >= miniCurveCutoffMs) {
      const zr = b.zonedReadings;
      const last = zr.length > 0 ? zr[zr.length - 1] : null;
      if (
        !last ||
        r.timestampMs - last.r.timestampMs >= 5 * 60_000 ||
        Math.abs(v - last.r.valueMgDl) >= 15 ||
        (v < t.urgentLow && last.r.valueMgDl >= t.urgentLow) ||
        (v > t.urgentHigh && last.r.valueMgDl <= t.urgentHigh)
      ) {
        zr.push({ r, minuteOfDay: hr * 60 + zp.minute });
      }
    }

    if (hr >= 0 && hr < 6) {
      nightW += w;
      nightSum += vw;
      if (inTarget) nightInRangeW += w;
    } else {
      dayW += w;
      daySum += vw;
      if (inTarget) dayInRangeW += w;
    }
  }

  const dailyRows = Array.from(dayMap.values()).sort((a, b) =>
    b.dayKey.localeCompare(a.dayKey),
  );

  const crossDaySlots: number[][] = Array.from({ length: 48 }, () => []);
  let hasMultiDayOverlap = false;
  for (const b of dayMap.values()) {
    for (let i = 0; i < 48; i++) {
      const cnt = b.agpCnt[i];
      if (cnt > 0) {
        const arr = crossDaySlots[i];
        arr.push(b.agpSum[i] / cnt);
        if (arr.length >= 2) hasMultiDayOverlap = true;
      }
    }
  }
  const useMultiDayAgp = dailyRows.length > 1 && hasMultiDayOverlap;

  const slotAvgs = s.slots
    .map((label, idx) => ({
      label,
      avg: globalSlotW[idx] > 0 ? globalSlotSum[idx] / globalSlotW[idx] : null,
    }))
    .filter((x): x is { label: string; avg: number } => x.avg !== null);
  const highestSlot =
    slotAvgs.length > 0
      ? slotAvgs.reduce((a, b) => (b.avg > a.avg ? b : a))
      : null;
  const lowestSlot =
    slotAvgs.length > 0
      ? slotAvgs.reduce((a, b) => (b.avg < a.avg ? b : a))
      : null;

  const episodes = extractEpisodes(sorted, zonedParts, t, s);
  const lowEpisodes = episodes.filter((e) => e.isLow);
  const criticalLowEpisodes = episodes.filter((e) => e.code === 'ulow');
  const nightLowEpisodes = lowEpisodes.filter((e) => e.isNight);
  const highEpisodes = episodes.filter((e) => !e.isLow);
  const criticalHighEpisodes = episodes.filter((e) => e.code === 'uhigh');
  const longestHighMin = highEpisodes.reduce(
    (max, ep) => Math.max(max, Math.max(1, Math.round((ep.endMs - ep.startMs) / 60000))),
    0,
  );

  const agpSvg = buildAgpSvg(
    sorted,
    zonedParts,
    crossDaySlots,
    useMultiDayAgp,
    stats.maxReading ? stats.maxReading.valueMgDl : 0,
    t,
    unit,
    s,
  );
  const live = input.liveSnapshot ?? null;
  const liveTrend = live ? getTrendMeta(live.trendArrow, s.langCode) : null;

  const coverageText =
    stats.observedDays < days - 0.5
      ? `${stats.observedCoveragePct.toFixed(0)}% ${s.activeTrackingOf} (${stats.observedDays.toFixed(1)} / ${days} ${s.daysWord})`
      : `${stats.periodCoveragePct.toFixed(0)}% (${days} ${s.daysWord})`;

  const nightAvg = nightW > 0 ? nightSum / nightW : null;
  const nightTir = nightW > 0 ? (nightInRangeW / nightW) * 100 : null;
  const dayAvg = dayW > 0 ? daySum / dayW : null;
  const dayTir = dayW > 0 ? (dayInRangeW / dayW) * 100 : null;

  const targetRangeFormatted = `${formatGlucose(t.targetLow, unit)}–${formatGlucose(t.targetHigh, unit)} ${unit}`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(s.langCode)}" dir="${s.rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(s.titlePrefix)} - ${escapeHtml(displayPatient)}</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0;
    font-family: 'Segoe UI', 'Noto Sans', 'Hiragino Sans', 'Yu Gothic', Arial, Helvetica, sans-serif;
    color: #0f172a; background: #ffffff;
    font-size: 11px; line-height: 1.4;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .container { max-width: 100%; margin: 0 auto; padding: 0; }
  .header {
    display: flex; justify-content: space-between; align-items: flex-end;
    border-bottom: 2.5px solid #1e3a8a; padding-bottom: 8px; margin-bottom: 11px;
  }
  .header h1 { margin: 0; font-size: 16px; color: #1e3a8a; letter-spacing: -0.2px; }
  .header .sub { color: #334155; font-size: 10.5px; margin-top: 3px; }
  .header .right { text-align: end; font-size: 10px; color: #475569; line-height: 1.45; }
  .print-latest-bar {
    margin-top: 4px; font-size: 10.5px; color: #0f172a; background: #f1f5f9;
    display: inline-block; padding: 2px 7px; border-radius: 4px; border: 1px solid #cbd5e1;
  }
  .cards { display: grid; grid-template-columns: repeat(5, 1fr); gap: 7px; margin-bottom: 11px; }
  .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 8px; background: #f8fafc; }
  .card .label { font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.3px; font-weight: 700; }
  .card .val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
  .card .hint { font-size: 9px; color: #64748b; margin-top: 2px; line-height: 1.3; }
  .cv-pill {
    display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 8.5px; font-weight: 700;
    margin-inline-start: 4px; vertical-align: middle;
  }
  .cv-ok { background: #dcfce7; color: #166534; }
  .cv-warn { background: #fef3c7; color: #92400e; }
  .section { margin-bottom: 13px; page-break-inside: avoid; break-inside: avoid; }
  .section-title {
    font-size: 12px; font-weight: 700; color: #1e3a8a;
    border-inline-start: 3.5px solid #2563eb; padding-inline-start: 8px; margin: 0 0 6px 0;
  }
  .tir-bar { display: flex; height: 24px; border-radius: 5px; overflow: hidden; border: 1px solid #cbd5e1; margin-bottom: 6px; }
  .tir-seg { display: flex; align-items: center; justify-content: center; color: #fff; font-size: 10px; font-weight: 700; }
  .tir-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; font-size: 9.8px; margin-bottom: 6px; }
  .tir-item { border: 1px solid #e2e8f0; border-radius: 5px; padding: 4px 6px; background: #ffffff; }
  .tir-item strong { font-size: 11px; color: #0f172a; }
  .tir-item .sub-hr { color: #64748b; font-size: 9px; display: block; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-inline-end: 4px; vertical-align: middle; }
  .std-ref-box {
    background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 5px; padding: 5px 9px;
    font-size: 9.8px; color: #334155; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between;
  }
  .pattern-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7px; }
  .pattern-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 9px; background: #ffffff; font-size: 10.2px; }
  .pattern-box .p-title { font-weight: 700; color: #1e3a8a; font-size: 10px; margin-bottom: 2px; }
  .agp-legend {
    display: flex; flex-wrap: wrap; gap: 14px; font-size: 9.8px; color: #475569;
    margin-top: 4px; padding: 4px 6px; background: #f8fafc; border-radius: 4px;
  }
  .agp-swatch { display: inline-block; width: 14px; height: 8px; vertical-align: middle; margin-inline-end: 4px; border-radius: 2px; }
  .agp-line-swatch { display: inline-block; width: 14px; height: 3px; background: #1e3a8a; vertical-align: middle; margin-inline-end: 4px; }
  .daily-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
  .daily-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; background: #ffffff; page-break-inside: avoid; break-inside: avoid; }
  .daily-card-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; font-size: 9.8px; }
  .daily-card-head strong { color: #0f172a; font-size: 10.2px; }
  .daily-card-head span { color: #475569; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  thead { display: table-header-group; }
  tfoot { display: table-row-group; }
  th, td { border: 1px solid #cbd5e1; padding: 3.5px 4.5px; text-align: center; }
  th { background: #f1f5f9; font-weight: 700; color: #1e293b; }
  td.day-col { text-align: start; font-weight: 600; white-space: nowrap; }
  tr.summary-row td { border-top: 2px solid #1e3a8a; font-weight: 800; background: #eff6ff; }
  .cell-empty { color: #94a3b8; background: #fafafa; }
  .cell-ulow { background: #fecaca; color: #7f1d1d; font-weight: 700; }
  .cell-low { background: #fee2e2; color: #991b1b; font-weight: 600; }
  .cell-normal { background: #dcfce7; color: #14532d; font-weight: 600; }
  .cell-high { background: #fef3c7; color: #78350f; font-weight: 600; }
  .cell-uhigh { background: #fed7aa; color: #7c2d12; font-weight: 700; }
  .badge { padding: 1.5px 6px; border-radius: 4px; font-size: 9px; font-weight: 700; display: inline-block; }
  .badge-ulow { background: #dc2626; color: #fff; }
  .badge-low { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
  .badge-high { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
  .badge-uhigh { background: #ea580c; color: #fff; }
  .doctor-notes { border: 1px solid #94a3b8; border-radius: 6px; padding: 6px 10px; margin-top: 8px; page-break-inside: avoid; break-inside: avoid; }
  .doctor-notes .dn-title { font-size: 10px; font-weight: 700; color: #1e3a8a; margin-bottom: 3px; }
  .doctor-notes .dn-line { border-bottom: 1px dotted #cbd5e1; height: 15px; }
  .empty-note { padding: 18px; border: 1px dashed #94a3b8; border-radius: 6px; text-align: center; color: #475569; background: #f8fafc; }
  .footer-note { margin-top: 8px; font-size: 8.6px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 5px; line-height: 1.38; page-break-inside: avoid; break-inside: avoid; }
  .page-break-allow { page-break-inside: auto; break-inside: auto; }
  .page-break-before { page-break-before: always; break-before: page; }
  tr { page-break-inside: avoid; break-inside: avoid; }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <div>
      <h1>${escapeHtml(s.reportTitle)}</h1>
      <div class="sub">
        <strong>${escapeHtml(s.patientLabel)}:</strong> ${escapeHtml(displayPatient)}
        &nbsp;|&nbsp;
        <strong>${escapeHtml(s.periodLabel)}:</strong> ${ltr(`${escapeHtml(formatZonedDate(fromMs, timeZone, s.bcp47))} – ${escapeHtml(formatZonedDate(toMs, timeZone, s.bcp47))}`)} (${days} ${escapeHtml(s.daysUnit)})
        &nbsp;|&nbsp;
        <strong>${escapeHtml(s.targetLabel)}:</strong> ${ltr(escapeHtml(targetRangeFormatted))}
      </div>
      ${
        live && liveTrend
          ? `<div class="print-latest-bar"><strong>${escapeHtml(s.latestReadingLabel)}:</strong> ${ltr(`${formatGlucose(live.valueMgDl, unit)} ${unit} ${liveTrend.symbol}`)} (${escapeHtml(liveTrend.label)}) — ${ltr(escapeHtml(formatZonedDateTime(live.timestampMs, timeZone, s.bcp47)))}</div>`
          : ''
      }
    </div>
    <div class="right">
      <div><strong>${escapeHtml(s.generatedLabel)}:</strong> ${ltr(escapeHtml(formatZonedDateTime(generatedAt, timeZone, s.bcp47)))}</div>
      <div><strong>${escapeHtml(s.coverageLabel)}:</strong> ${escapeHtml(coverageText)}</div>
      <div><strong>${escapeHtml(s.timezoneLabel)}:</strong> ${ltr(escapeHtml(timeZone))}</div>
    </div>
  </div>

  ${
    stats.count === 0
      ? `<div class="empty-note">${escapeHtml(s.noReadingsMsg)}</div>`
      : `
  <div class="cards">
    <div class="card">
      <div class="label">${escapeHtml(s.avgGlucose)}</div>
      <div class="val">${ltr(`${formatGlucose(stats.mean, unit)} ${unit}`)}</div>
      <div class="hint">${ltr(`≈ ${formatSecondaryGlucose(stats.mean, unit)}`)} (${escapeHtml(s.timeWeightedHint)})</div>
    </div>
    <div class="card">
      <div class="label">${escapeHtml(s.estimatedA1c)}</div>
      <div class="val">${ltr(`${stats.gmi.toFixed(1)}%`)} <span style="font-size:10px;font-weight:600;color:#475569;">(${ltr(`${stats.gmiMmolMol} mmol/mol`)})</span></div>
      <div class="hint">${stats.observedDays < 14 ? `${stats.observedDays.toFixed(1)} ${escapeHtml(s.gmiShortDataHint)}` : escapeHtml(s.gmiStandardHint)}</div>
    </div>
    <div class="card">
      <div class="label">${escapeHtml(s.variabilityCv)}</div>
      <div class="val">${ltr(`${stats.cv.toFixed(1)}%`)}<span class="cv-pill ${stats.isStableCv ? 'cv-ok' : 'cv-warn'}">${escapeHtml(stats.isStableCv ? s.cvStable : s.cvVariable)}</span></div>
      <div class="hint">${escapeHtml(s.sdHint)}: ${ltr(`±${formatGlucose(stats.sd, unit)} ${unit}`)} (${ltr('≤36%')})</div>
    </div>
    <div class="card">
      <div class="label">${escapeHtml(s.lowestReading)}</div>
      <div class="val" style="color:#b91c1c;">${stats.minReading ? ltr(`${formatGlucose(stats.minReading.valueMgDl, unit)} ${unit}`) : '-'}</div>
      <div class="hint">${stats.minReading ? ltr(escapeHtml(formatZonedDateTime(stats.minReading.timestampMs, timeZone, s.bcp47))) : ''}</div>
    </div>
    <div class="card">
      <div class="label">${escapeHtml(s.highestReading)}</div>
      <div class="val" style="color:#c2410c;">${stats.maxReading ? ltr(`${formatGlucose(stats.maxReading.valueMgDl, unit)} ${unit}`) : '-'}</div>
      <div class="hint">${stats.maxReading ? ltr(escapeHtml(formatZonedDateTime(stats.maxReading.timestampMs, timeZone, s.bcp47))) : ''}</div>
    </div>
  </div>

  <div class="section">
    <h2 class="section-title">${escapeHtml(s.sec1Title)} • ${stats.count} ${escapeHtml(s.readingsWord)}, ${dailyRows.length} ${escapeHtml(s.daysWord)})</h2>
    <div class="tir-bar">
      ${stats.pctVeryLow >= 0.8 ? `<div class="tir-seg" style="width:${stats.pctVeryLow.toFixed(2)}%;background:#b91c1c;">${stats.pctVeryLow >= 5 ? `${stats.pctVeryLow.toFixed(0)}%` : ''}</div>` : ''}
      ${stats.pctLow >= 0.8 ? `<div class="tir-seg" style="width:${stats.pctLow.toFixed(2)}%;background:#ef4444;">${stats.pctLow >= 5 ? `${stats.pctLow.toFixed(0)}%` : ''}</div>` : ''}
      ${stats.pctNormal >= 0.8 ? `<div class="tir-seg" style="width:${stats.pctNormal.toFixed(2)}%;background:#22c55e;">${stats.pctNormal >= 5 ? `${stats.pctNormal.toFixed(0)}%` : ''}</div>` : ''}
      ${stats.pctHigh >= 0.8 ? `<div class="tir-seg" style="width:${stats.pctHigh.toFixed(2)}%;background:#f59e0b;">${stats.pctHigh >= 5 ? `${stats.pctHigh.toFixed(0)}%` : ''}</div>` : ''}
      ${stats.pctVeryHigh >= 0.8 ? `<div class="tir-seg" style="width:${stats.pctVeryHigh.toFixed(2)}%;background:#ea580c;">${stats.pctVeryHigh >= 5 ? `${stats.pctVeryHigh.toFixed(0)}%` : ''}</div>` : ''}
    </div>
    <div class="tir-grid">
      <div class="tir-item">
        <div><span class="dot" style="background:#b91c1c;"></span>${escapeHtml(s.urgentLow)} (${ltr(`&lt;${formatGlucose(t.urgentLow, unit)}`)})</div>
        <strong>${ltr(`${stats.pctVeryLow.toFixed(1)}%`)}</strong>
        <span class="sub-hr">${escapeHtml(formatHoursPerDay(stats.pctVeryLow, s))}</span>
      </div>
      <div class="tir-item">
        <div><span class="dot" style="background:#ef4444;"></span>${escapeHtml(s.low)} (${ltr(`${formatGlucose(t.urgentLow, unit)}–${formatBandBelowMax(t.targetLow, unit, t.urgentLow)}`)})</div>
        <strong>${ltr(`${stats.pctLow.toFixed(1)}%`)}</strong>
        <span class="sub-hr">${escapeHtml(formatHoursPerDay(stats.pctLow, s))}</span>
      </div>
      <div class="tir-item" style="border-color:#86efac;background:#f0fdf4;">
        <div><span class="dot" style="background:#22c55e;"></span>${escapeHtml(s.normal)} (${ltr(`${formatGlucose(t.targetLow, unit)}–${formatGlucose(t.targetHigh, unit)}`)})</div>
        <strong style="color:#15803d;">${ltr(`${stats.pctNormal.toFixed(1)}%`)}</strong>
        <span class="sub-hr">${escapeHtml(formatHoursPerDay(stats.pctNormal, s))}</span>
      </div>
      <div class="tir-item">
        <div><span class="dot" style="background:#f59e0b;"></span>${escapeHtml(s.high)} (${ltr(`${formatBandAboveMin(t.targetHigh, unit, t.urgentHigh)}–${formatGlucose(t.urgentHigh, unit)}`)})</div>
        <strong>${ltr(`${stats.pctHigh.toFixed(1)}%`)}</strong>
        <span class="sub-hr">${escapeHtml(formatHoursPerDay(stats.pctHigh, s))}</span>
      </div>
      <div class="tir-item">
        <div><span class="dot" style="background:#ea580c;"></span>${escapeHtml(s.urgentHigh)} (${ltr(`&gt;${formatGlucose(t.urgentHigh, unit)}`)})</div>
        <strong>${ltr(`${stats.pctVeryHigh.toFixed(1)}%`)}</strong>
        <span class="sub-hr">${escapeHtml(formatHoursPerDay(stats.pctVeryHigh, s))}</span>
      </div>
    </div>
    <div class="std-ref-box">
      <span><strong>${escapeHtml(s.stdRefLabel)} (${ltr(`${formatGlucose(70, unit)}–${formatGlucose(180, unit)}`)}):</strong> ${ltr(`${stats.stdPct70to180.toFixed(1)}%`)} <em>(${ltr(escapeHtml(s.stdTirTarget))})</em></span>
      <span><strong>${ltr(`${formatBandAboveMin(180, unit, 250)}–${formatGlucose(250, unit)} ${unit}`)}:</strong> ${ltr(`${stats.stdPct181to250.toFixed(1)}%`)}</span>
      <span><strong>${ltr(`&gt;${formatGlucose(250, unit)} ${unit}`)}:</strong> ${ltr(`${stats.stdPctAbove250.toFixed(1)}%`)} <em>(${ltr(escapeHtml(s.severeHyperTarget))})</em></span>
      <span><strong>${escapeHtml(s.hypoLabel)} (${ltr(`&lt;${formatGlucose(70, unit)}`)}):</strong> ${ltr(`${stats.stdPctBelow70.toFixed(1)}%`)} <em>(${ltr(escapeHtml(s.hypoTarget))})</em></span>
      <span><strong>${escapeHtml(s.severeHypoLabel)} (${ltr(`&lt;${formatGlucose(54, unit)}`)}):</strong> ${ltr(`${stats.stdPctBelow54.toFixed(1)}%`)} <em>(${ltr(escapeHtml(s.severeHypoTarget))})</em></span>
    </div>
  </div>

  <div class="section">
    <h2 class="section-title">${escapeHtml(s.sec2Title)}</h2>
    <div class="pattern-grid">
      <div class="pattern-box">
        <div class="p-title">${escapeHtml(s.nightVsDayTitle)}</div>
        <div>
          ${escapeHtml(s.nightWord)}: <strong>${nightAvg !== null ? ltr(`${formatGlucose(nightAvg, unit)} ${unit}`) : escapeHtml(s.noDataWord)}</strong>${nightTir !== null ? ` (${ltr(`${nightTir.toFixed(0)}%`)} ${escapeHtml(s.inTargetWord)})` : ''}
          &nbsp;|&nbsp;
          ${escapeHtml(s.dayWord)}: <strong>${dayAvg !== null ? ltr(`${formatGlucose(dayAvg, unit)} ${unit}`) : escapeHtml(s.noDataWord)}</strong>${dayTir !== null ? ` (${ltr(`${dayTir.toFixed(0)}%`)} ${escapeHtml(s.inTargetWord)})` : ''}
        </div>
      </div>
      <div class="pattern-box">
        <div class="p-title">${escapeHtml(s.highLowSlotTitle)}</div>
        <div>
          ${escapeHtml(s.highestWord)}: <strong>${highestSlot ? `${escapeHtml(highestSlot.label)} (${ltr(`${formatGlucose(highestSlot.avg, unit)} ${unit}`)})` : '—'}</strong>
          &nbsp;|&nbsp;
          ${escapeHtml(s.lowestWord)}: <strong>${lowestSlot ? `${escapeHtml(lowestSlot.label)} (${ltr(`${formatGlucose(lowestSlot.avg, unit)} ${unit}`)})` : '—'}</strong>
        </div>
      </div>
      <div class="pattern-box">
        <div class="p-title">${escapeHtml(s.hypoSafetyTitle)} (${ltr(`&lt;${formatGlucose(t.targetLow, unit)} ${unit}`)})</div>
        <div>
          ${escapeHtml(s.totalWord)} <strong>${lowEpisodes.length}</strong> ${escapeHtml(s.eventsWord)} (${nightLowEpisodes.length} ${escapeHtml(s.nightWord)}, ${lowEpisodes.length - nightLowEpisodes.length} ${escapeHtml(s.dayWord)})
          &nbsp;|&nbsp;
          ${escapeHtml(s.urgentWord)} (${ltr(`&lt;${formatGlucose(t.urgentLow, unit)}`)}): <strong style="color:${criticalLowEpisodes.length > 0 ? '#b91c1c' : '#15803d'};">${criticalLowEpisodes.length} ${escapeHtml(s.eventsWord)}</strong>
        </div>
      </div>
      <div class="pattern-box">
        <div class="p-title">${escapeHtml(s.hyperSummaryTitle)} (${ltr(`&gt;${formatGlucose(t.targetHigh, unit)} ${unit}`)})</div>
        <div>
          ${escapeHtml(s.totalWord)} <strong>${highEpisodes.length}</strong> ${escapeHtml(s.eventsWord)}
          &nbsp;|&nbsp;
          ${escapeHtml(s.urgentWord)} (${ltr(`&gt;${formatGlucose(t.urgentHigh, unit)}`)}): <strong style="color:${criticalHighEpisodes.length > 0 ? '#c2410c' : '#15803d'};">${criticalHighEpisodes.length} ${escapeHtml(s.eventsWord)}</strong>
          ${longestHighMin > 0 ? `&nbsp;|&nbsp; ${escapeHtml(s.longestWord)}: <strong>${longestHighMin} ${escapeHtml(s.minShort)}</strong>` : ''}
        </div>
      </div>
    </div>
  </div>

  <div class="section">
    <h2 class="section-title">${escapeHtml(s.sec3Title)}</h2>
    ${agpSvg}
    <div class="agp-legend">
      ${
        !useMultiDayAgp
          ? `<span><span class="agp-line-swatch"></span>${escapeHtml(s.singleDayCurveLabel)} <em>${escapeHtml(s.singleDayNote)}</em></span>`
          : `<span><span class="agp-line-swatch"></span>${escapeHtml(s.medianLegend)}</span>
             <span><span class="agp-swatch" style="background:rgba(37,99,235,0.32);"></span>${escapeHtml(s.iqrLegend)}</span>
             <span><span class="agp-swatch" style="background:rgba(59,130,246,0.16);border:1px solid #93c5fd;"></span>${escapeHtml(s.p1090Legend)}</span>`
      }
      <span><span class="agp-swatch" style="background:rgba(34,197,94,0.22);border:1px solid #16a34a;"></span>${escapeHtml(s.patientTargetLegend)} (${ltr(escapeHtml(targetRangeFormatted))})</span>
    </div>
  </div>

  <div class="section page-break-allow page-break-before">
    <h2 class="section-title">${escapeHtml(s.sec4Title)} (${Math.min(14, dailyRows.length)} ${escapeHtml(s.daysUnit)})</h2>
    <div class="daily-grid">
      ${dailyRows
        .slice(0, 14)
        .map((d) => {
          const avgDay = d.allW > 0 ? d.allSum / d.allW : 0;
          const minDay = d.minVal;
          const maxDay = d.maxVal;
          const tirDay = d.allW > 0 ? Math.round((d.inRangeW / d.allW) * 100) : 0;
          return `
            <div class="daily-card">
              <div class="daily-card-head">
                <strong>${escapeHtml(d.fullDateLabel)}</strong>
                <span>${escapeHtml(s.avgShort)}: <strong>${formatGlucose(avgDay, unit)}</strong> • ${escapeHtml(s.tirShort)}: <strong>${ltr(`${tirDay}%`)}</strong> • ${ltr(`${formatGlucose(minDay, unit)}–${formatGlucose(maxDay, unit)}`)}</span>
              </div>
              ${buildDailyMiniCurveSvg(d.zonedReadings, t, unit)}
            </div>
          `;
        })
        .join('')}
    </div>
  </div>

  <div class="section page-break-allow">
    <h2 class="section-title">${escapeHtml(s.sec5Title)} (${unit})</h2>
    <table>
      <thead>
        <tr>
          <th>${escapeHtml(s.colDate)}</th>
          ${s.slotsShortHtml.map((htmlLabel) => `<th>${htmlLabel}</th>`).join('')}
          <th>${s.colDayAvgHtml}</th>
          <th>${escapeHtml(s.colMinMax)}</th>
          <th>${s.colInRangeHtml}</th>
        </tr>
      </thead>
      <tbody>
        ${dailyRows
          .map((d) => {
            const avgDay = d.allW > 0 ? d.allSum / d.allW : 0;
            const minDay = d.minVal;
            const maxDay = d.maxVal;
            const tirDay = d.allW > 0 ? Math.round((d.inRangeW / d.allW) * 100) : 0;
            return `<tr>
              <td class="day-col">${escapeHtml(d.dateLabel)}</td>
              ${d.slotW
                .map((sw, idx) => {
                  const v = sw > 0 ? d.slotSum[idx] / sw : null;
                  return `<td class="${getCellClass(v !== null ? Math.round(v) : null, t)}">${v !== null ? formatGlucose(v, unit) : '—'}</td>`;
                })
                .join('')}
              <td class="${getCellClass(Math.round(avgDay), t)}"><strong>${formatGlucose(avgDay, unit)}</strong></td>
              <td>${ltr(`${formatGlucose(minDay, unit)} / ${formatGlucose(maxDay, unit)}`)}</td>
              <td><strong>${ltr(`${tirDay}%`)}</strong></td>
            </tr>`;
          })
          .join('')}
        <tr class="summary-row">
          <td class="day-col">${escapeHtml(s.periodAvgRow)}</td>
          ${globalSlotW
            .map((sw, idx) => {
              const v = sw > 0 ? globalSlotSum[idx] / sw : null;
              return `<td class="${getCellClass(v !== null ? Math.round(v) : null, t)}">${v !== null ? formatGlucose(v, unit) : '—'}</td>`;
            })
            .join('')}
          <td class="${getCellClass(Math.round(stats.mean), t)}">${formatGlucose(stats.mean, unit)}</td>
          <td>${ltr(`${stats.minReading ? formatGlucose(stats.minReading.valueMgDl, unit) : '-'} / ${stats.maxReading ? formatGlucose(stats.maxReading.valueMgDl, unit) : '-'}`)}</td>
          <td>${ltr(`${stats.pctNormal.toFixed(0)}%`)}</td>
        </tr>
      </tbody>
    </table>
  </div>

  <div class="section page-break-allow">
    <h2 class="section-title">${escapeHtml(s.sec6Title)} (${lowEpisodes.length} ${escapeHtml(s.lowEventsWord)}, ${highEpisodes.length} ${escapeHtml(s.highEventsWord)})</h2>
    ${
      episodes.length === 0
        ? `<div style="color:#15803d;font-weight:600;padding:6px 0;">${escapeHtml(s.noOutOfRangeMsg)}</div>`
        : `<table>
            <thead>
              <tr>
                <th>${escapeHtml(s.colDate)}</th>
                <th>${escapeHtml(s.colTimeRange)}</th>
                <th>${escapeHtml(s.colPeriod)}</th>
                <th>${escapeHtml(s.colDuration)}</th>
                <th>${escapeHtml(s.colCategory)}</th>
                <th>${escapeHtml(s.colExtremeVal)}</th>
                <th>${escapeHtml(s.colCount)}</th>
              </tr>
            </thead>
            <tbody>
              ${episodes
                .slice(0, 60)
                .map((ep) => {
                  const durMin = Math.max(
                    1,
                    Math.round((ep.endMs - ep.startMs) / 60000),
                  );
                  return `<tr>
                    <td>${ltr(escapeHtml(formatZonedDate(ep.startMs, timeZone, s.bcp47)))}</td>
                    <td>${ltr(`${escapeHtml(formatZonedTime(ep.startMs, timeZone, s.bcp47))} – ${escapeHtml(formatZonedTime(ep.endMs, timeZone, s.bcp47))}`)}</td>
                    <td>${escapeHtml(ep.isNight ? s.nightWord : s.dayWord)}</td>
                    <td>${durMin} ${escapeHtml(s.minShort)}</td>
                    <td><span class="badge ${ep.badgeClass}">${escapeHtml(ep.label)}</span></td>
                    <td><strong>${ltr(`${formatGlucose(ep.extremeVal, unit)} ${unit}`)}</strong></td>
                    <td>${ep.count}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
          ${episodes.length > 60 ? `<div style="font-size:9.5px;color:#64748b;margin-top:4px;">${escapeHtml(s.maxEpisodesNote)} ${episodes.length})</div>` : ''}`
    }
  </div>

  <div class="doctor-notes">
    <div class="dn-title">${escapeHtml(s.doctorNotesTitle)}</div>
    <div class="dn-line"></div>
    <div class="dn-line"></div>
    <div class="dn-line"></div>
  </div>`
  }

  <div class="footer-note">
    <div><strong>${escapeHtml(s.methodologyLabel)}</strong> ${escapeHtml(s.methodologyText)}</div>
    <div><strong>${escapeHtml(s.thresholdsLabel)}</strong> ${escapeHtml(s.urgentLow)} ${ltr(`&lt;${formatGlucose(t.urgentLow, unit)}`)} | ${escapeHtml(s.normal)} ${ltr(escapeHtml(targetRangeFormatted))} | ${escapeHtml(s.urgentHigh)} ${ltr(`&gt;${formatGlucose(t.urgentHigh, unit)} ${unit}`)}. ${escapeHtml(s.disclaimerText)}</div>
    ${input.localOnlyWarning ? `<div style="margin-top:4px;color:#92400e;font-weight:600;">${escapeHtml(s.localOnlyNotice)}</div>` : ''}
  </div>
</div>
</body>
</html>`;
}
