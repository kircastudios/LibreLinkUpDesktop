export type GlucoseReading = {
  timestampMs: number;
  valueMgDl: number;
  trendArrow?: number;
  source: 'live' | 'graph' | 'cloud';
};

export function extractMgDl(pt: any): number | null {
  if (!pt || typeof pt !== 'object') return null;
  if (pt.ValueInMgPerDl !== undefined && pt.ValueInMgPerDl !== null) {
    const v = Number(pt.ValueInMgPerDl);
    return Number.isFinite(v) && v > 0 && v <= 1000 ? v : null;
  }
  if (pt.Value !== undefined && pt.Value !== null) {
    const raw = Number(pt.Value);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    // GlucoseUnits === 0 denotes mmol/L, 1 denotes mg/dL in Abbott LibreView API
    const isMmol = pt.GlucoseUnits === 0 || (pt.GlucoseUnits !== 1 && raw < 35);
    const mgdl = isMmol ? raw * 18.0182 : raw;
    return mgdl > 0 && mgdl <= 1000 ? mgdl : null;
  }
  return null;
}

export function parseLibreTimestamp(
  factoryTimestamp?: string | null,
  localTimestamp?: string | null,
): number | null {
  const parseString = (raw: string, assumeUtc: boolean): number | null => {
    const s = raw.trim();
    if (!s) return null;

    // LibreView FactoryTimestamp (always UTC): M/D/YYYY h:mm:ss AM/PM (or 24h)
    const mdy = s.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i,
    );
    if (mdy) {
      let month = Number(mdy[1]);
      let day = Number(mdy[2]);
      if (month > 12 && day <= 12) {
        const tmp = month;
        month = day;
        day = tmp;
      }
      const year = Number(mdy[3]);
      let hour = Number(mdy[4]);
      const minute = Number(mdy[5]);
      const second = mdy[6] ? Number(mdy[6]) : 0;
      const ampm = mdy[7]?.toUpperCase();
      if (ampm === 'PM' && hour < 12) hour += 12;
      if (ampm === 'AM' && hour === 12) hour = 0;

      if (assumeUtc) {
        return Date.UTC(year, month - 1, day, hour, minute, second);
      }
      return new Date(year, month - 1, day, hour, minute, second).getTime();
    }

    if (s.includes('-')) {
      const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
      const normalized = s.includes('T') ? s : s.replace(' ', 'T');
      const candidate = hasTz
        ? normalized
        : assumeUtc
          ? `${normalized}Z`
          : normalized;
      const parsed = Date.parse(candidate);
      if (!Number.isNaN(parsed)) return parsed;
    }

    const fallback = Date.parse(s);
    return Number.isNaN(fallback) ? null : fallback;
  };

  if (factoryTimestamp) {
    const ms = parseString(factoryTimestamp, true);
    if (ms !== null) return ms;
  }
  if (localTimestamp) {
    const ms = parseString(localTimestamp, false);
    if (ms !== null) return ms;
  }
  return null;
}

export function extractReadingsFromGraphResponse(
  connection: any,
  graphData: any[],
): GlucoseReading[] {
  const out: GlucoseReading[] = [];

  if (Array.isArray(graphData)) {
    for (const pt of graphData) {
      const val = extractMgDl(pt);
      if (val === null) continue;
      const tsMs = parseLibreTimestamp(pt?.FactoryTimestamp, pt?.Timestamp);
      if (!tsMs) continue;
      out.push({
        timestampMs: tsMs,
        valueMgDl: Math.round(val),
        trendArrow:
          typeof pt?.TrendArrow === 'number' ? pt.TrendArrow : undefined,
        source: 'graph',
      });
    }
  }

  const cur = connection?.glucoseMeasurement;
  if (cur) {
    const val = extractMgDl(cur);
    const tsMs = parseLibreTimestamp(cur?.FactoryTimestamp, cur?.Timestamp);
    if (val !== null && tsMs) {
      out.push({
        timestampMs: tsMs,
        valueMgDl: Math.round(val),
        trendArrow:
          typeof cur?.TrendArrow === 'number' ? cur.TrendArrow : undefined,
        source: 'live',
      });
    }
  }

  return mergeReadings([], out);
}

export function mergeReadings(
  existing: GlucoseReading[],
  incoming: GlucoseReading[],
): GlucoseReading[] {
  const map = new Map<number, GlucoseReading>();

  const put = (r: GlucoseReading) => {
    if (
      !r ||
      !Number.isFinite(r.timestampMs) ||
      !Number.isFinite(r.valueMgDl) ||
      r.valueMgDl <= 0
    ) {
      return;
    }
    const prev = map.get(r.timestampMs);
    if (!prev) {
      map.set(r.timestampMs, {
        timestampMs: r.timestampMs,
        valueMgDl: Math.round(r.valueMgDl),
        trendArrow: r.trendArrow,
        source: r.source,
      });
    } else {
      map.set(r.timestampMs, {
        timestampMs: r.timestampMs,
        valueMgDl: Math.round(r.valueMgDl),
        trendArrow: r.trendArrow ?? prev.trendArrow,
        source: r.source === 'live' ? 'live' : prev.source,
      });
    }
  };

  for (const r of existing) put(r);
  for (const r of incoming) put(r);

  return Array.from(map.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );
}
