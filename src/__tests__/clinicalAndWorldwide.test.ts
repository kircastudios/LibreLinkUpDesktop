import fs from 'fs';
import path from 'path';
import {
  computeNextPollDelayMs,
  extractRegionFromJwt,
  resolveEffectiveRegion,
  resolveLoginRegion,
  VALID_REGIONS,
} from '../renderer/lib/linkup';
import {
  computeZonedDayBounds,
  generateDoctorReportHtml as generateCloudReportHtml,
} from '../../cloud-tracker/src/reportHtml';
import {
  extractMgDl,
  mergeReadings,
  parseLibreTimestamp,
} from '../renderer/lib/history';
import {
  computeTimeWeightedStats,
  createZonedResolver,
  extractEpisodes,
  generateDoctorReportHtml,
  getTrendMeta,
} from '../renderer/lib/reportGenerator';
import {
  getReportStrings,
  SUPPORTED_REPORT_LANGS,
} from '../renderer/lib/reportI18n';
import {
  DEFAULT_THRESHOLDS,
  evaluateAlertTrigger,
} from '../renderer/stores/alertStore';
import {
  clampSignalLossMinutes,
  extractActiveSensorInfo,
  formatCompactDuration,
  resolveSensorDisplayState,
} from '../renderer/lib/sensorStatus';
import { countries, languages, windowModes } from '../renderer/config/app';

describe('Worldwide LibreView API & Region Resolution', () => {
  it('supports all 12 Abbott LibreView regions', () => {
    const expected = [
      'global', 'ae', 'ap', 'au', 'ca', 'de', 'eu', 'eu2', 'fr', 'jp', 'la', 'us',
    ];
    for (const r of expected) {
      expect(VALID_REGIONS.has(r)).toBe(true);
      expect(countries.some((c) => c.value === r)).toBe(true);
    }
  });

  it('resolves non-cluster country codes like TR via JWT region', () => {
    const fakeJwt = `hdr.${Buffer.from(JSON.stringify({ region: 'eu' })).toString('base64url')}.sig`;
    expect(extractRegionFromJwt(fakeJwt)).toBe('eu');
    expect(resolveEffectiveRegion('tr', fakeJwt)).toBe('eu');
    expect(
      resolveLoginRegion({
        responseRegion: null,
        token: fakeJwt,
        activeRegion: 'global',
        userCountry: 'TR',
      }),
    ).toBe('eu');
  });
});

describe('Glucose Parsing, Timestamps & Trend Arrows', () => {
  it('handles mg/dL and mmol/L fallback safely including explicit GlucoseUnits=1', () => {
    expect(extractMgDl({ ValueInMgPerDl: 142, Value: 7.9, GlucoseUnits: 0 })).toBe(142);
    expect(Math.round(extractMgDl({ Value: 6.7, GlucoseUnits: 0 })!)).toBe(121);
    expect(extractMgDl({ Value: 32, GlucoseUnits: 1 })).toBe(32);
    expect(extractMgDl({ ValueInMgPerDl: 0 })).toBeNull();
    expect(extractMgDl({ ValueInMgPerDl: 1500 })).toBeNull();
  });

  it('parses US FactoryTimestamp, ISO UTC, and EU D/M/YYYY fallbacks', () => {
    expect(parseLibreTimestamp('12/2/2026 3:15:00 PM', null)).toBe(
      Date.UTC(2026, 11, 2, 15, 15, 0),
    );
    expect(parseLibreTimestamp('2026-12-02 15:15:00', null)).toBe(
      Date.UTC(2026, 11, 2, 15, 15, 0),
    );
    const euMs = parseLibreTimestamp(null, '25/1/2026 14:30:00');
    expect(euMs).not.toBeNull();
    expect(new Date(euMs!).getMonth()).toBe(0);
  });

  it('deduplicates and sorts merged readings', () => {
    const merged = mergeReadings(
      [{ timestampMs: 2000, valueMgDl: 120, source: 'graph' }],
      [
        { timestampMs: 1000, valueMgDl: 110, source: 'graph' },
        { timestampMs: 2000, valueMgDl: 125, trendArrow: 4, source: 'live' },
      ],
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].timestampMs).toBe(1000);
    expect(merged[1].valueMgDl).toBe(125);
    expect(merged[1].trendArrow).toBe(4);
  });

  it('maps Abbott trend arrows 1..5 accurately', () => {
    expect(getTrendMeta(1, 'en').symbol).toBe('↓');
    expect(getTrendMeta(2, 'en').symbol).toBe('↘');
    expect(getTrendMeta(3, 'en').symbol).toBe('→');
    expect(getTrendMeta(4, 'en').symbol).toBe('↗');
    expect(getTrendMeta(5, 'en').symbol).toBe('↑');
  });
});

describe('Clinical ATTD/ADA Statistics, DST Timezones & Doctor PDF HTML', () => {
  it('computes Voronoi time-weighted ATTD/ADA bands and IFCC GMI mmol/mol', () => {
    const readings = [
      { timestampMs: 0, valueMgDl: 50, source: 'cloud' as const },
      { timestampMs: 15 * 60_000, valueMgDl: 65, source: 'cloud' as const },
      { timestampMs: 30 * 60_000, valueMgDl: 120, source: 'cloud' as const },
      { timestampMs: 45 * 60_000, valueMgDl: 210, source: 'cloud' as const },
      { timestampMs: 60 * 60_000, valueMgDl: 280, source: 'cloud' as const },
    ];
    const stats = computeTimeWeightedStats(
      readings,
      { urgentLow: 54, targetLow: 70, targetHigh: 180, urgentHigh: 250 },
      0,
      60 * 60_000,
    );
    expect(stats.stdPctBelow54).toBeGreaterThan(0);
    expect(stats.stdPctBelow70).toBeGreaterThan(stats.stdPctBelow54);
    expect(
      stats.stdPctBelow70 +
        stats.stdPct70to180 +
        stats.stdPct181to250 +
        stats.stdPctAbove250,
    ).toBeCloseTo(100, 1);
    expect(stats.gmiMmolMol).toBe(Math.round(12.71 + 0.26117 * stats.mean));
  });

  it('matches native Intl across US DST spring-forward and fall-back transitions', () => {
    const tz = 'America/New_York';
    const resolve = createZonedResolver(tz);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    for (const base of [Date.UTC(2026, 2, 8, 5, 0), Date.UTC(2026, 10, 1, 4, 0)]) {
      for (let m = 0; m <= 240; m += 30) {
        const ts = base + m * 60_000;
        const got = resolve(ts);
        const parts = Object.fromEntries(
          fmt.formatToParts(new Date(ts)).map((p) => [p.type, p.value]),
        );
        expect(got.dayKey).toBe(`${parts.year}-${parts.month}-${parts.day}`);
        expect(got.hour).toBe(Number(parts.hour) % 24);
        expect(got.minute).toBe(Number(parts.minute));
      }
    }
  });

  it('escapes XSS, isolates Arabic RTL operators with <bdi dir="ltr">, uses Gregorian calendar, and has zero NaN', () => {
    const html = generateDoctorReportHtml({
      patientName: '<script>alert(1)</script>فاطمة',
      readings: [
        { timestampMs: 0, valueMgDl: 65, source: 'cloud' },
        { timestampMs: 300_000, valueMgDl: 140, source: 'cloud' },
        { timestampMs: 600_000, valueMgDl: 210, source: 'cloud' },
      ],
      thresholds: { urgentLow: 54, targetLow: 70, targetHigh: 180, urgentHigh: 250 },
      days: 1,
      fromMs: 0,
      toMs: 600_000,
      lang: 'ar',
      unit: 'mmol/L',
      timeZone: 'Asia/Dubai',
      generatedAtMs: 600_000,
    });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('(<bdi dir="ltr">3.0–3.8</bdi>)');
    expect(html).toContain('(<bdi dir="ltr">3.9–10.0</bdi>)');
    expect(html).toContain('(<bdi dir="ltr">10.1–13.9</bdi>)');
    expect(html).toContain('<bdi dir="ltr">&lt;3.0</bdi>');
    expect(html).toContain('<bdi dir="ltr">&gt;13.9</bdi>');
    expect(html).toContain('<bdi dir="ltr">≤36%</bdi>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('NaN');
    expect(getReportStrings('ar').bcp47).toBe('ar-SA-u-ca-gregory-nu-latn');
  });

  it('merges continuous out-of-range excursions and escalates severity to urgent', () => {
    const base = Date.UTC(2026, 5, 1, 10, 0);
    const readings = [
      { timestampMs: base, valueMgDl: 195, source: 'cloud' as const },
      { timestampMs: base + 15 * 60_000, valueMgDl: 270, source: 'cloud' as const },
      { timestampMs: base + 30 * 60_000, valueMgDl: 210, source: 'cloud' as const },
      { timestampMs: base + 45 * 60_000, valueMgDl: 130, source: 'cloud' as const },
      { timestampMs: base + 60 * 60_000, valueMgDl: 65, source: 'cloud' as const },
      { timestampMs: base + 75 * 60_000, valueMgDl: 48, source: 'cloud' as const },
      { timestampMs: base + 90 * 60_000, valueMgDl: 62, source: 'cloud' as const },
    ];
    const resolve = createZonedResolver('UTC');
    const zoned = readings.map((r) => resolve(r.timestampMs));
    const eps = extractEpisodes(
      readings,
      zoned,
      { urgentLow: 54, targetLow: 70, targetHigh: 180, urgentHigh: 250 },
      getReportStrings('en'),
    );
    expect(eps).toHaveLength(2);
    // Reversed chronological: newest (low) first, oldest (high) second
    expect(eps[0].code).toBe('ulow');
    expect(eps[0].count).toBe(3);
    expect(eps[0].extremeVal).toBe(48);
    expect(eps[0].endMs - eps[0].startMs).toBe(30 * 60_000);
    expect(eps[1].code).toBe('uhigh');
    expect(eps[1].count).toBe(3);
    expect(eps[1].extremeVal).toBe(270);
    expect(eps[1].endMs - eps[1].startMs).toBe(30 * 60_000);
  });

  it('uses single-day AGP mode for <24h cross-midnight sessions and avoids inverted mmol/L bands', () => {
    const t1 = Date.UTC(2026, 5, 1, 22, 0);
    const t2 = Date.UTC(2026, 5, 2, 2, 0);
    const html = generateDoctorReportHtml({
      patientName: 'CrossMidnight',
      readings: [
        { timestampMs: t1, valueMgDl: 120, source: 'cloud' },
        { timestampMs: t1 + 30 * 60_000, valueMgDl: 130, source: 'cloud' },
        { timestampMs: t2, valueMgDl: 110, source: 'cloud' },
      ],
      thresholds: { urgentLow: 68, targetLow: 69, targetHigh: 180, urgentHigh: 181 },
      days: 1,
      fromMs: t1,
      toMs: t2,
      lang: 'en',
      unit: 'mmol/L',
      timeZone: 'UTC',
      generatedAtMs: t2,
    });
    expect(html).toContain(getReportStrings('en').singleDayCurveLabel);
    expect(html).not.toContain('3.8–3.7');
    expect(html).not.toContain('10.1–10.0');
  });

  it('renders Up-Right (↗) arrow for tray trend 4 rather than Up-Left', () => {
    const traySrc = fs.readFileSync(
      path.resolve(__dirname, '../renderer/lib/trayManager.ts'),
      'utf8',
    );
    const line4 = traySrc
      .split(/\r?\n/)
      .find((l) => l.trim().startsWith('4: `<svg'));
    expect(line4).toBeDefined();
    // Base arrow points to x=12 (right), flipped vertically with scale(1,-1) => Up-Right
    expect(line4).toContain('M3.64645 3.64644');
    expect(line4).toContain('transform="scale(1,-1) translate(0,-15)"');
  });
});

describe('Localization Completeness (15 Desktop + 10 Clinical Report Languages)', () => {
  it('has identical complete keys and valid placeholders across all 15 desktop locales', () => {
    const i18nDir = path.resolve(__dirname, '../renderer/i18n');
    const en = JSON.parse(fs.readFileSync(path.join(i18nDir, 'en.json'), 'utf8'));
    const enKeys = Object.keys(en).sort();
    expect(languages).toHaveLength(15);
    for (const l of languages) {
      const loc = JSON.parse(
        fs.readFileSync(path.join(i18nDir, `${l.value}.json`), 'utf8'),
      );
      expect(Object.keys(loc).sort()).toEqual(enKeys);
    }
  });

  it('has 10 complete clinical report languages with zero untranslated English leaks', () => {
    expect(SUPPORTED_REPORT_LANGS).toHaveLength(10);
    const en = getReportStrings('en');
    for (const { code } of SUPPORTED_REPORT_LANGS) {
      const loc = getReportStrings(code);
      expect(loc.langCode).toBe(code);
      if (code !== 'en') {
        expect(loc.reportTitle).not.toBe(en.reportTitle);
        expect(loc.periodAvgRow).not.toBe(en.periodAvgRow);
        expect(loc.doctorNotesTitle).not.toBe(en.doctorNotesTitle);
        expect(loc.localOnlyNotice).not.toBe(en.localOnlyNotice);
      }
    }
  });
});

describe('Critical-Only Sound Alerts, Local-Only Report Warning & Language Sync', () => {
  it('plays audio only on critical low/high when soundOnlyOnCritical is true', () => {
    const thresholds = { ...DEFAULT_THRESHOLDS };

    // Normal
    expect(
      evaluateAlertTrigger(110, thresholds, {
        audioAlertEnabled: true,
        soundOnlyOnCritical: true,
      }),
    ).toEqual({ severity: 'normal', isCritical: false, shouldPlaySound: false });

    // Non-critical low / high: silent when soundOnlyOnCritical=true, audible when false
    expect(
      evaluateAlertTrigger(65, thresholds, {
        audioAlertEnabled: true,
        soundOnlyOnCritical: true,
      }),
    ).toEqual({ severity: 'outOfRange', isCritical: false, shouldPlaySound: false });

    expect(
      evaluateAlertTrigger(210, thresholds, {
        audioAlertEnabled: true,
        soundOnlyOnCritical: false,
      }),
    ).toEqual({ severity: 'outOfRange', isCritical: false, shouldPlaySound: true });

    // Critical low & critical high: always play sound when audioAlertEnabled=true
    expect(
      evaluateAlertTrigger(49, thresholds, {
        audioAlertEnabled: true,
        soundOnlyOnCritical: true,
      }),
    ).toEqual({ severity: 'urgentLow', isCritical: true, shouldPlaySound: true });

    expect(
      evaluateAlertTrigger(275, thresholds, {
        audioAlertEnabled: true,
        soundOnlyOnCritical: true,
      }),
    ).toEqual({ severity: 'urgentHigh', isCritical: true, shouldPlaySound: true });

    // Master mute overrides everything
    expect(
      evaluateAlertTrigger(42, thresholds, {
        audioAlertEnabled: false,
        soundOnlyOnCritical: true,
      }),
    ).toEqual({ severity: 'urgentLow', isCritical: true, shouldPlaySound: false });
  });

  it('includes localized localOnlyNotice footer warning only when localOnlyWarning=true and matches selected language', () => {
    const base = {
      patientName: 'Test',
      readings: [
        { timestampMs: 0, valueMgDl: 110, source: 'graph' as const },
        { timestampMs: 300_000, valueMgDl: 120, source: 'graph' as const },
      ],
      thresholds: { urgentLow: 54, targetLow: 70, targetHigh: 180, urgentHigh: 250 },
      days: 1,
      fromMs: 0,
      toMs: 300_000,
      timeZone: 'UTC',
      generatedAtMs: 300_000,
    };

    const htmlTrWarn = generateDoctorReportHtml({
      ...base,
      lang: 'tr',
      localOnlyWarning: true,
    });
    expect(htmlTrWarn).toContain(getReportStrings('tr').doctorNotesTitle);
    expect(htmlTrWarn).toContain(getReportStrings('tr').localOnlyNotice);

    const htmlEnNoWarn = generateDoctorReportHtml({
      ...base,
      lang: 'en',
      localOnlyWarning: false,
    });
    expect(htmlEnNoWarn).toContain(getReportStrings('en').doctorNotesTitle);
    expect(htmlEnNoWarn).not.toContain(getReportStrings('en').localOnlyNotice);
  });
});

describe('Sensor Warmup, Signal Loss Blank Screen, Floating Modes, Focus Safety & Task Manager Name', () => {
  it('clamps signal loss timeout strictly to 5..60 minutes with default 15', () => {
    expect(clampSignalLossMinutes(undefined)).toBe(15);
    expect(clampSignalLossMinutes('bad')).toBe(15);
    expect(clampSignalLossMinutes(1)).toBe(5);
    expect(clampSignalLossMinutes(5)).toBe(5);
    expect(clampSignalLossMinutes(22.4)).toBe(22);
    expect(clampSignalLossMinutes(999)).toBe(60);
  });

  it('detects 60-minute sensor warmup even when an older sensor reading is still present', () => {
    const nowMs = Date.UTC(2026, 11, 15, 16, 20, 0);
    const activatedSec = Math.floor((nowMs - 20 * 60_000) / 1000);
    const oldReadingIso = new Date(nowMs - 25 * 60_000).toISOString();

    const state = resolveSensorDisplayState({
      connection: {
        glucoseMeasurement: {
          ValueInMgPerDl: 145,
          TrendArrow: 3,
          FactoryTimestamp: oldReadingIso,
        },
      },
      activeSensors: [{ sensor: { a: activatedSec, w: 60, sn: 'TEST123', pt: 4 } }],
      nowMs,
      signalLossMinutes: 15,
    });

    expect(state.kind).toBe('warmup');
    if (state.kind === 'warmup') {
      expect(state.remainingMinutes).toBe(40);
    }
  });

  it('handles 2-minute PC clock skew during brand-new sensor warmup', () => {
    const nowMs = Date.UTC(2026, 11, 15, 16, 0, 0);
    const activatedSec = Math.floor((nowMs + 45_000) / 1000);
    const info = extractActiveSensorInfo(null, [{ sensor: { a: activatedSec, w: 60 } }]);
    expect(info).not.toBeNull();

    const state = resolveSensorDisplayState({
      connection: {},
      activeSensors: [{ sensor: { a: activatedSec, w: 60 } }],
      nowMs,
      signalLossMinutes: 15,
    });
    expect(state.kind).toBe('warmup');
    if (state.kind === 'warmup') {
      expect(state.remainingMinutes).toBe(60);
    }
  });

  it('blanks display into signalLoss when reading age >= signalLossMinutes and noSensor when absent', () => {
    const nowMs = Date.UTC(2026, 11, 15, 16, 30, 0);
    const freshTs = new Date(nowMs - 5 * 60_000).toISOString();
    const staleTs = new Date(nowMs - 16 * 60_000).toISOString();

    const okState = resolveSensorDisplayState({
      connection: {
        glucoseMeasurement: { ValueInMgPerDl: 122, TrendArrow: 4, FactoryTimestamp: freshTs },
      },
      activeSensors: [],
      nowMs,
      signalLossMinutes: 15,
    });
    expect(okState.kind).toBe('ok');

    const lostState = resolveSensorDisplayState({
      connection: {
        glucoseMeasurement: { ValueInMgPerDl: 122, TrendArrow: 4, FactoryTimestamp: staleTs },
      },
      activeSensors: [],
      nowMs,
      signalLossMinutes: 15,
    });
    expect(lostState.kind).toBe('signalLoss');

    const custom5mLost = resolveSensorDisplayState({
      connection: {
        glucoseMeasurement: { ValueInMgPerDl: 122, TrendArrow: 4, FactoryTimestamp: freshTs },
      },
      activeSensors: [],
      nowMs,
      signalLossMinutes: 5,
    });
    expect(custom5mLost.kind).toBe('signalLoss');

    const noSensorState = resolveSensorDisplayState({
      connection: {},
      activeSensors: [],
      nowMs,
      signalLossMinutes: 15,
    });
    expect(noSensorState.kind).toBe('noSensor');
  });

  it('exposes only overlay and overlayTransparent window modes (no windowed)', () => {
    const vals = windowModes.map((m) => m.value);
    expect(vals).toEqual(['overlay', 'overlayTransparent']);
    expect(vals).not.toContain('windowed');
  });

  it('never steals focus in alertHandler and keeps Task Manager FileDescription clean while preserving userData', () => {
    const alertSrc = fs.readFileSync(
      path.resolve(__dirname, '../main/alertHandler.ts'),
      'utf8',
    );
    const alertCodeOnly = alertSrc
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    expect(alertCodeOnly).toContain('showInactive()');
    expect(alertCodeOnly).not.toContain('mainWindow.focus()');
    expect(alertCodeOnly).not.toContain('mainWindow.show()');
    expect(alertCodeOnly).toContain('shakeWindowWithoutFocus');

    const releasePkg = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, '../../release/app/package.json'),
        'utf8',
      ),
    );
    expect(releasePkg.name).toBe('librelinkupdesktop');
    expect(releasePkg.productName).toBeUndefined();
    expect(releasePkg.description).toBe('LibreLinkUp Desktop');
  });
});

describe('Phase-Aligned Fast Polling, Cloud Dark Mode & Data Cleanup/Reset', () => {
  it('computes phase-aligned fast poll delays and backs off on HTTP 429/430', () => {
    const now = Date.UTC(2026, 11, 15, 20, 0, 15);
    // Fresh reading 15s ago -> wait until ~62s mark (47s)
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 15_000,
        nowMs: now,
      }),
    ).toBe(47_000);

    // Fresh reading 54s ago -> wait 8s (right after next 60s heartbeat)
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 54_000,
        nowMs: now,
      }),
    ).toBe(8_000);

    // Reading is due (65s old) -> fast 10s catch-up
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 65_000,
        nowMs: now,
      }),
    ).toBe(10_000);

    // Stale >3m -> ease to 20s
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 200_000,
        nowMs: now,
      }),
    ).toBe(20_000);

    // Warmup / noSensor -> 25s
    expect(computeNextPollDelayMs({ stateKind: 'warmup', nowMs: now })).toBe(25_000);
    expect(computeNextPollDelayMs({ stateKind: 'noSensor', nowMs: now })).toBe(25_000);

    // HTTP 429 exponential backoff + Retry-After respect
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 65_000,
        nowMs: now,
        consecutiveRateLimits: 1,
        retryAfterSec: 45,
      }),
    ).toBe(45_000);
    expect(
      computeNextPollDelayMs({
        stateKind: 'ok',
        lastReadingTsMs: now - 65_000,
        nowMs: now,
        consecutiveRateLimits: 3,
      }),
    ).toBe(120_000);
  });

  it('computes exact DST-safe UTC bounds for zoned local calendar day deletion', () => {
    const ist = computeZonedDayBounds('2026-12-15', 'Europe/Istanbul');
    expect(ist).not.toBeNull();
    expect(ist!.endMs - ist!.startMs).toBe(24 * 3600_000);
    expect(ist!.startMs).toBe(Date.UTC(2026, 11, 14, 21, 0, 0));

    // US Eastern DST spring-forward (23-hour day) & fall-back (25-hour day)
    const spring = computeZonedDayBounds('2026-03-08', 'America/New_York');
    expect(spring).not.toBeNull();
    expect(spring!.endMs - spring!.startMs).toBe(23 * 3600_000);

    const fall = computeZonedDayBounds('2026-11-01', 'America/New_York');
    expect(fall).not.toBeNull();
    expect(fall!.endMs - fall!.startMs).toBe(25 * 3600_000);

    // Half-hour timezone (+05:30)
    const india = computeZonedDayBounds('2026-06-15', 'Asia/Kolkata');
    expect(india).not.toBeNull();
    expect(india!.endMs - india!.startMs).toBe(24 * 3600_000);
    expect(india!.startMs).toBe(Date.UTC(2026, 5, 14, 18, 30, 0));

    // Invalid calendar dates rejected
    expect(computeZonedDayBounds('2026-02-30', 'UTC')).toBeNull();
    expect(computeZonedDayBounds('bad-date', 'UTC')).toBeNull();
  });

  it('renders workers.dev with default dark mode, theme toggle, sparse-day cleanup, per-day delete, and reset modal', () => {
    const day1 = Date.UTC(2026, 11, 14, 0, 0, 0);
    const day2 = Date.UTC(2026, 11, 15, 0, 0, 0);
    const readings = [
      // Day 1: full coverage across 7 slots
      ...Array.from({ length: 24 }, (_, hr) => ({
        timestampMs: day1 + hr * 3600_000 + 600_000,
        valueMgDl: 115 + (hr % 4) * 5,
      })),
      // Day 2: sparse/incomplete day (only 1 reading -> 1 slot)
      { timestampMs: day2 + 9 * 3600_000, valueMgDl: 132 },
    ];

    const html = generateCloudReportHtml({
      patientName: 'Test User',
      readings,
      thresholds: { urgentLow: 54, targetLow: 70, targetHigh: 180, urgentHigh: 250 },
      days: 7,
      fromMs: day1 - 86400_000,
      toMs: day2 + 86400_000,
      lang: 'tr',
      unit: 'mg/dL',
      timeZone: 'UTC',
      liveSnapshot: {
        valueMgDl: 132,
        trendArrow: 3,
        trendSymbol: '→',
        trendLabel: 'Stabil',
        deltaMgDl: 2,
        deltaMinutes: 1,
        timestampMs: day2 + 9 * 3600_000,
        syncedAtMs: day2 + 9 * 3600_000,
        patientName: 'Test User',
      },
      interactiveControls: {
        lastSyncMs: day2 + 9 * 3600_000,
      },
    });

    // Default dark mode enabled on screen & anti-flash script
    expect(html).toContain('<html lang="tr" dir="ltr" class="dark">');
    expect(html).toContain("localStorage.getItem('llu_theme')==='light'");
    expect(html).toContain('id="btnThemeToggle"');
    expect(html).toContain('toggleTheme()');
    // Dark theme scoped strictly to @media screen so @media print stays white clinical paper
    expect(html).toContain('@media screen {');
    expect(html).toContain('html.dark body { background: #0b1120;');
    // Sparse day detection (Day 2 has <4 slots -> count = 1)
    expect(html).toContain('Eksik Günleri Temizle (1)');
    expect(html).toContain('openCleanSparseModal()');
    // Per-day delete button with safe data-daykey attribute
    expect(html).toContain('data-daykey="2026-12-15"');
    expect(html).toContain('openDeleteDayModal(this.dataset.daykey,this.dataset.daylabel)');
    // Reset all data button & modal
    expect(html).toContain('openResetAllModal()');
    expect(html).toContain('Sıfırdan Başla');
    expect(html).toContain('/api/readings/delete-days');
    expect(html).toContain('/api/readings/reset');
    // Phase-aligned smart live polling helper
    expect(html).toContain('computeSmartWaitSec');
  });

  it('formats long signal loss durations cleanly and configures skipTaskbar + transparent background', () => {
    expect(formatCompactDuration(15, { d: 'g', h: 'sa', m: 'dk' })).toBe('15 dk');
    expect(formatCompactDuration(60, { d: 'g', h: 'sa', m: 'dk' })).toBe('1 sa');
    expect(formatCompactDuration(125, { d: 'g', h: 'sa', m: 'dk' })).toBe('2 sa 5 dk');
    expect(formatCompactDuration(1440, { d: 'g', h: 'sa', m: 'dk' })).toBe('1 g');
    expect(formatCompactDuration(1560, { d: 'g', h: 'sa', m: 'dk' })).toBe('1 g 2 sa');

    const mainSrc = fs.readFileSync(
      path.resolve(__dirname, '../main/main.ts'),
      'utf8',
    );
    expect(mainSrc).toContain('skipTaskbar');
    expect(mainSrc).toContain("backgroundColor: '#00000000'");
  });
});
