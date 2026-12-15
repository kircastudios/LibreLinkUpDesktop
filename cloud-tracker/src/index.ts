import {
  ensureResetAfterColumn,
  LibreEnv,
  sanitizeSecret,
  sha256Bytes,
  syncLibreLiveOnly,
  syncLibreReadings,
} from './libre';
import {
  computeZonedDayBounds,
  formatZonedDateTime,
  generateDoctorReportHtml,
  getTrendMeta,
  LiveSnapshot,
  normalizeTimeZone,
  normalizeUnit,
} from './reportHtml';
import { getReportStrings, SUPPORTED_REPORT_LANGS } from './reportI18n';

const SUPPORTED_LANG_SET = new Set(SUPPORTED_REPORT_LANGS.map((l) => l.code));
let auxTablesReady = false;

function detectLangFromHeader(acceptLang: string | null): string | null {
  if (!acceptLang) return null;
  for (const part of acceptLang.split(',')) {
    const code = part.split(';')[0].trim().toLowerCase().split(/[-_]/)[0];
    if (SUPPORTED_LANG_SET.has(code)) {
      return code;
    }
  }
  return null;
}

function securityHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
}

function htmlCspHeader(): Record<string, string> {
  return {
    'Content-Security-Policy':
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  };
}

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...securityHeaders(),
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

async function constantTimeSecretMatch(
  expected: string,
  provided: string,
): Promise<boolean> {
  if (!expected || !provided) return false;
  const [a, b] = await Promise.all([
    sha256Bytes(expected),
    sha256Bytes(provided),
  ]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function checkAuth(
  request: Request,
  url: URL,
  env: LibreEnv,
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const expected = sanitizeSecret(env.REPORT_SECRET, true);
  if (!expected) {
    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          error:
            'REPORT_SECRET is not configured. Set it via: npx wrangler secret put REPORT_SECRET',
        },
        503,
      ),
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerRx = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = bearerRx ? bearerRx[1].trim() : '';
  const queryKey = (url.searchParams.get('key') || '').trim();

  const [bearerMatch, queryMatch] = await Promise.all([
    constantTimeSecretMatch(expected, bearer),
    constantTimeSecretMatch(expected, queryKey),
  ]);

  if (bearerMatch || queryMatch) {
    return { ok: true };
  }

  return {
    ok: false,
    response: new Response(
      'Unauthorized. Append ?key=YOUR_REPORT_SECRET or send Authorization: Bearer <REPORT_SECRET>.',
      {
        status: 401,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          ...securityHeaders(),
          ...corsHeaders(),
        },
      },
    ),
  };
}

function clampInt(
  raw: string | number | null | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanPatientName(raw?: string | null): string | null {
  const s = sanitizeSecret(raw ?? undefined, true);
  return s ? s.slice(0, 80) : null;
}

async function ensureAuxTables(db: D1Database) {
  if (auxTablesReady) return;
  await db.batch([
    db.prepare(
      'CREATE TABLE IF NOT EXISTS sync_status (id INTEGER PRIMARY KEY CHECK (id = 1), last_ok_ms INTEGER, last_err_ms INTEGER, last_error TEXT)',
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS user_prefs (id INTEGER PRIMARY KEY CHECK (id = 1), lang TEXT, unit TEXT, timezone TEXT, reset_after_ms INTEGER)',
    ),
  ]);
  await ensureResetAfterColumn(db);
  auxTablesReady = true;
}

function computeLiveNextPollSec(
  latestTimestampMs: number | null,
  nowMs: number,
  rateLimited: boolean,
): number {
  if (rateLimited) return 45;
  if (!latestTimestampMs) return 15;
  const ageMs = nowMs - latestTimestampMs;
  if (ageMs < -5_000) return 20;
  if (ageMs < 55_000) {
    return Math.max(8, Math.min(58, Math.ceil((62_000 - Math.max(0, ageMs)) / 1000)));
  }
  if (ageMs < 180_000) return 10;
  return 20;
}

async function recordSyncStatus(
  db: D1Database,
  ok: boolean,
  errorMsg?: string | null,
) {
  try {
    await ensureAuxTables(db);
    const now = Date.now();
    if (ok) {
      await db
        .prepare(
          `INSERT INTO sync_status (id, last_ok_ms, last_err_ms, last_error)
           VALUES (1, ?, NULL, NULL)
           ON CONFLICT(id) DO UPDATE SET last_ok_ms = excluded.last_ok_ms, last_error = NULL`,
        )
        .bind(now)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO sync_status (id, last_ok_ms, last_err_ms, last_error)
           VALUES (1, NULL, ?, ?)
           ON CONFLICT(id) DO UPDATE SET last_err_ms = excluded.last_err_ms, last_error = excluded.last_error`,
        )
        .bind(now, (errorMsg || 'Unknown sync error').slice(0, 500))
        .run();
    }
  } catch (e) {
    console.error('recordSyncStatus failed:', e);
  }
}

async function readSyncStatus(db: D1Database) {
  try {
    await ensureAuxTables(db);
    return await db
      .prepare(
        'SELECT last_ok_ms, last_err_ms, last_error FROM sync_status WHERE id = 1',
      )
      .first<{
        last_ok_ms: number | null;
        last_err_ms: number | null;
        last_error: string | null;
      }>();
  } catch {
    return null;
  }
}

async function readUserPrefs(db: D1Database) {
  try {
    await ensureAuxTables(db);
    return await db
      .prepare('SELECT lang, unit, timezone FROM user_prefs WHERE id = 1')
      .first<{
        lang: string | null;
        unit: string | null;
        timezone: string | null;
      }>();
  } catch {
    return null;
  }
}

interface PrefetchedMeta {
  cache?: { patient_name: string | null; updated_at: number | null } | null;
  settings?: { patient_name: string | null } | null;
  syncStat?: { last_ok_ms: number | null } | null;
}

// O(1) live snapshot — scans only the 12 most recent rows (no full-table COUNT(*))
async function buildLiveSnapshot(
  env: LibreEnv,
  lang: string,
  syncWarning?: string | null,
  prefetched?: PrefetchedMeta,
): Promise<LiveSnapshot | null> {
  const recent = await env.DB.prepare(
    'SELECT timestamp_ms, value_mg_dl, trend_arrow FROM readings ORDER BY timestamp_ms DESC LIMIT 12',
  ).all<{
    timestamp_ms: number;
    value_mg_dl: number;
    trend_arrow: number | null;
  }>();

  const rows = recent.results || [];
  if (rows.length === 0) return null;

  const latest = rows[0];
  let deltaMgDl: number | null = null;
  let deltaMinutes: number | null = null;

  for (let i = 1; i < rows.length; i++) {
    const gapMs = latest.timestamp_ms - rows[i].timestamp_ms;
    if (gapMs >= 45_000 && gapMs <= 30 * 60_000) {
      deltaMgDl = latest.value_mg_dl - rows[i].value_mg_dl;
      deltaMinutes = Math.max(1, Math.round(gapMs / 60_000));
      break;
    }
  }

  let trendArrow = latest.trend_arrow;
  if (trendArrow === null || trendArrow === undefined) {
    for (let i = 1; i < rows.length; i++) {
      if (
        rows[i].trend_arrow !== null &&
        rows[i].trend_arrow !== undefined &&
        latest.timestamp_ms - rows[i].timestamp_ms <= 10 * 60_000
      ) {
        trendArrow = rows[i].trend_arrow;
        break;
      }
    }
  }

  const trend = getTrendMeta(trendArrow, lang);

  const [cache, settings, syncStat] = await Promise.all([
    prefetched && 'cache' in prefetched
      ? Promise.resolve(prefetched.cache ?? null)
      : env.DB.prepare(
          'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
        ).first<{ patient_name: string | null; updated_at: number | null }>(),
    prefetched && 'settings' in prefetched
      ? Promise.resolve(prefetched.settings ?? null)
      : env.DB.prepare('SELECT patient_name FROM settings WHERE id = 1').first<{
          patient_name: string | null;
        }>(),
    prefetched && 'syncStat' in prefetched
      ? Promise.resolve(prefetched.syncStat ?? null)
      : readSyncStatus(env.DB),
  ]);

  const patientName =
    cleanPatientName(settings?.patient_name) ||
    cleanPatientName(env.PATIENT_NAME) ||
    cleanPatientName(cache?.patient_name) ||
    getReportStrings(lang).defaultPatient;

  return {
    valueMgDl: latest.value_mg_dl,
    trendArrow: trend.arrow,
    trendSymbol: trend.symbol,
    trendLabel: trend.label,
    deltaMgDl,
    deltaMinutes,
    timestampMs: latest.timestamp_ms,
    syncedAtMs: syncStat?.last_ok_ms ?? cache?.updated_at ?? null,
    patientName,
    syncWarning: syncWarning ?? null,
  };
}

export default {
  async scheduled(
    _event: ScheduledEvent,
    env: LibreEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      syncLibreReadings(env)
        .then(async (res) => {
          console.log(
            'Scheduled LibreLinkUp sync OK:',
            JSON.stringify({
              insertedOrUpdated: res.insertedOrUpdated,
              region: res.region,
            }),
          );
          await recordSyncStatus(env.DB, true);
        })
        .catch(async (err: any) => {
          const msg = err?.message || String(err);
          console.error('Scheduled LibreLinkUp sync FAILED:', msg);
          await recordSyncStatus(env.DB, false, msg);
        }),
    );
  },

  async fetch(request: Request, env: LibreEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...securityHeaders(), ...corsHeaders() },
      });
    }

    const url = new URL(request.url);

    // Minimal unauthenticated liveness check (no health/PII/count leakage)
    if (url.pathname === '/api/health') {
      return jsonResponse({ ok: true, service: 'librelinkup-cloud-tracker' });
    }

    const auth = await checkAuth(request, url, env);
    if (!auth.ok) {
      return auth.response;
    }

    if (url.pathname === '/api/status' && request.method === 'GET') {
      await ensureAuxTables(env.DB);
      const [countRow, syncStat, prefs] = await Promise.all([
        env.DB.prepare(
          'SELECT COUNT(*) as total, MIN(timestamp_ms) as oldest, MAX(timestamp_ms) as newest FROM readings',
        ).first<{
          total: number;
          oldest: number | null;
          newest: number | null;
        }>(),
        readSyncStatus(env.DB),
        readUserPrefs(env.DB),
      ]);
      return jsonResponse(
        {
          ok: true,
          totalReadings: countRow?.total ?? 0,
          oldestMs: countRow?.oldest ?? null,
          newestMs: countRow?.newest ?? null,
          lastOkMs: syncStat?.last_ok_ms ?? null,
          lastErrMs: syncStat?.last_err_ms ?? null,
          lastError: syncStat?.last_error ?? null,
          prefs: prefs ?? null,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    if (url.pathname === '/api/live' && request.method === 'GET') {
      await ensureAuxTables(env.DB);
      const force = url.searchParams.get('force') === '1';
      const [syncStat, prefs, latestRow] = await Promise.all([
        readSyncStatus(env.DB),
        readUserPrefs(env.DB),
        env.DB.prepare(
          'SELECT MAX(timestamp_ms) AS latest_ts FROM readings',
        ).first<{ latest_ts: number | null }>(),
      ]);
      const lang =
        url.searchParams.get('lang') ||
        prefs?.lang ||
        sanitizeSecret(env.DEFAULT_LANG, true) ||
        detectLangFromHeader(request.headers.get('Accept-Language')) ||
        'en';
      const timeZone = normalizeTimeZone(
        url.searchParams.get('tz') ||
          prefs?.timezone ||
          sanitizeSecret(env.TIMEZONE, true) ||
          'UTC',
      );

      const now = Date.now();
      const lastOk = syncStat?.last_ok_ms ?? 0;
      const lastErr = syncStat?.last_err_ms ?? 0;
      const prevRateLimited = Boolean(
        syncStat?.last_error && /RATE_LIMITED|429|430/i.test(syncStat.last_error),
      );
      const latestTs = latestRow?.latest_ts ?? null;
      const readingAgeMs = latestTs ? now - latestTs : Infinity;

      let syncWarning: string | null = null;
      let rateLimitedNow = false;
      let effectiveSyncStat = syncStat;

      // Phase-aligned lightweight live sync:
      // - When a fresh reading (<58s) is already in D1, return cached snapshot in ~5ms (0 Abbott requests).
      // - Once a new sensor reading is due (>=58s old) or forced, fetch ONLY /connections (~1 KB, 1 D1 row)
      //   at most every 9s (8s when forced), with automatic 45s backoff on HTTP 429/430.
      const rateLimitCooldownOk = !prevRateLimited || now - lastErr >= 45_000;
      const shouldSyncLive = force
        ? now - lastOk >= 8_000
        : readingAgeMs >= 58_000 && now - lastOk >= 9_000 && rateLimitCooldownOk;

      if (shouldSyncLive) {
        try {
          await syncLibreLiveOnly(env);
          await recordSyncStatus(env.DB, true);
          effectiveSyncStat = {
            last_ok_ms: Date.now(),
            last_err_ms: null,
            last_error: null,
          };
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          syncWarning = errMsg;
          rateLimitedNow = /RATE_LIMITED|429|430/i.test(errMsg);
          await recordSyncStatus(env.DB, false, errMsg);
        }
      }

      const snapshot = await buildLiveSnapshot(env, lang, syncWarning, {
        syncStat: effectiveSyncStat,
      });
      const afterNow = Date.now();
      if (!snapshot) {
        return jsonResponse(
          {
            ok: true,
            empty: true,
            nextPollSec: computeLiveNextPollSec(null, afterNow, rateLimitedNow),
            syncWarning: syncWarning || null,
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      const s = getReportStrings(lang);
      return jsonResponse(
        {
          ok: true,
          ...snapshot,
          nextPollSec: computeLiveNextPollSec(
            snapshot.timestampMs,
            afterNow,
            rateLimitedNow,
          ),
          timestampStr: formatZonedDateTime(
            snapshot.timestampMs,
            timeZone,
            s.bcp47,
          ),
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    if (url.pathname === '/api/settings' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          urgentLow?: unknown;
          targetLow?: unknown;
          targetHigh?: unknown;
          urgentHigh?: unknown;
          patientName?: unknown;
          lang?: unknown;
          unit?: unknown;
          timeZone?: unknown;
        };

        const parseStrictInt = (v: unknown): number | null => {
          if (v === null || v === undefined || v === '') return null;
          const n = Number(v);
          return Number.isFinite(n) ? Math.round(n) : null;
        };

        const hasAnyThreshold =
          body.urgentLow !== undefined ||
          body.targetLow !== undefined ||
          body.targetHigh !== undefined ||
          body.urgentHigh !== undefined;

        const cleanLang =
          typeof body.lang === 'string' && body.lang.trim()
            ? getReportStrings(body.lang).langCode
            : null;
        const cleanUnit =
          typeof body.unit === 'string' && body.unit.trim()
            ? normalizeUnit(body.unit)
            : null;
        const cleanTz =
          typeof body.timeZone === 'string' && body.timeZone.trim()
            ? normalizeTimeZone(body.timeZone)
            : null;

        await ensureAuxTables(env.DB);

        if (hasAnyThreshold) {
          const uLow = parseStrictInt(body.urgentLow);
          const low = parseStrictInt(body.targetLow);
          const high = parseStrictInt(body.targetHigh);
          const uHigh = parseStrictInt(body.urgentHigh);

          if (
            uLow === null ||
            low === null ||
            high === null ||
            uHigh === null ||
            uLow < 30 ||
            uLow > 120 ||
            low < 40 ||
            low > 150 ||
            high < 120 ||
            high > 400 ||
            uHigh < 150 ||
            uHigh > 500 ||
            !(uLow < low && low < high && high < uHigh)
          ) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'Invalid thresholds: require 30≤UrgentLow≤120, 40≤Low≤150, 120≤High≤400, 150≤UrgentHigh≤500 and UrgentLow < Low < High < UrgentHigh.',
              },
              400,
            );
          }

          const hasPatientField = typeof body.patientName === 'string';
          const pName = hasPatientField
            ? cleanPatientName(body.patientName as string)
            : null;

          if (hasPatientField) {
            await env.DB.prepare(
              `INSERT INTO settings (id, urgent_low, target_low, target_high, urgent_high, patient_name)
               VALUES (1, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 urgent_low = excluded.urgent_low,
                 target_low = excluded.target_low,
                 target_high = excluded.target_high,
                 urgent_high = excluded.urgent_high,
                 patient_name = excluded.patient_name`,
            )
              .bind(uLow, low, high, uHigh, pName)
              .run();
          } else {
            await env.DB.prepare(
              `INSERT INTO settings (id, urgent_low, target_low, target_high, urgent_high, patient_name)
               VALUES (1, ?, ?, ?, ?, NULL)
               ON CONFLICT(id) DO UPDATE SET
                 urgent_low = excluded.urgent_low,
                 target_low = excluded.target_low,
                 target_high = excluded.target_high,
                 urgent_high = excluded.urgent_high`,
            )
              .bind(uLow, low, high, uHigh)
              .run();
          }
        } else if (!cleanLang && !cleanUnit && !cleanTz) {
          return jsonResponse(
            {
              ok: false,
              error:
                'No valid settings fields provided (expected thresholds or lang/unit/timeZone).',
            },
            400,
          );
        }

        if (cleanLang || cleanUnit || cleanTz) {
          await env.DB.prepare(
            `INSERT INTO user_prefs (id, lang, unit, timezone)
             VALUES (1, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               lang = COALESCE(excluded.lang, user_prefs.lang),
               unit = COALESCE(excluded.unit, user_prefs.unit),
               timezone = COALESCE(excluded.timezone, user_prefs.timezone)`,
          )
            .bind(cleanLang, cleanUnit, cleanTz)
            .run();
        }

        return jsonResponse({ ok: true });
      } catch (err: any) {
        return jsonResponse(
          { ok: false, error: err?.message || 'Unable to save settings' },
          400,
        );
      }
    }

    if (url.pathname === '/api/sync' && request.method === 'POST') {
      try {
        const result = await syncLibreReadings(env);
        await recordSyncStatus(env.DB, true);
        return jsonResponse({ ok: true, ...result });
      } catch (err: any) {
        const msg = err?.message || String(err);
        await recordSyncStatus(env.DB, false, msg);
        return jsonResponse({ ok: false, error: msg }, 500);
      }
    }

    if (
      url.pathname === '/api/readings/delete-days' &&
      request.method === 'POST'
    ) {
      try {
        const body = (await request.json().catch(() => null)) as {
          dayKeys?: unknown;
          timeZone?: unknown;
        } | null;
        if (!body || !Array.isArray(body.dayKeys) || body.dayKeys.length === 0) {
          return jsonResponse(
            { ok: false, error: 'dayKeys array is required.' },
            400,
          );
        }
        await ensureAuxTables(env.DB);
        const prefs = await readUserPrefs(env.DB);
        const timeZone = normalizeTimeZone(
          (typeof body.timeZone === 'string' && body.timeZone.trim()) ||
            prefs?.timezone ||
            sanitizeSecret(env.TIMEZONE, true) ||
            'UTC',
        );

        const uniqueKeys = Array.from(
          new Set(
            body.dayKeys
              .filter((k): k is string => typeof k === 'string')
              .map((k) => k.trim()),
          ),
        ).slice(0, 366);

        const boundsList: Array<{ startMs: number; endMs: number }> = [];
        for (const key of uniqueKeys) {
          const b = computeZonedDayBounds(key, timeZone);
          if (b) boundsList.push(b);
        }

        if (boundsList.length === 0) {
          return jsonResponse(
            { ok: false, error: 'No valid YYYY-MM-DD dayKeys provided.' },
            400,
          );
        }

        const stmt = env.DB.prepare(
          'DELETE FROM readings WHERE timestamp_ms >= ? AND timestamp_ms < ?',
        );
        let deletedRows = 0;
        for (let i = 0; i < boundsList.length; i += 40) {
          const slice = boundsList.slice(i, i + 40);
          const results = await env.DB.batch(
            slice.map((b) => stmt.bind(b.startMs, b.endMs)),
          );
          for (const r of results) {
            deletedRows += Number(r?.meta?.changes ?? 0);
          }
        }

        return jsonResponse({
          ok: true,
          deletedDays: boundsList.length,
          deletedRows,
        });
      } catch (err: any) {
        return jsonResponse(
          { ok: false, error: err?.message || 'Unable to delete selected days.' },
          500,
        );
      }
    }

    if (url.pathname === '/api/readings/reset' && request.method === 'POST') {
      try {
        const body = (await request.json().catch(() => ({}))) as {
          resync?: unknown;
        } | null;
        const shouldResync = Boolean(body?.resync);
        await ensureAuxTables(env.DB);

        const now = Date.now();
        // When starting fresh without resync, block all pre-reset 12h /graph history from sneaking back.
        // When resync=true, allow only the brand-new current live reading within the last 2 minutes.
        const resetAfterMs = shouldResync ? now - 120_000 : now;

        const delRes = await env.DB.prepare('DELETE FROM readings').run();
        const deletedRows = Number(delRes?.meta?.changes ?? 0);

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO user_prefs (id, lang, unit, timezone, reset_after_ms)
             VALUES (1, NULL, NULL, NULL, ?)
             ON CONFLICT(id) DO UPDATE SET reset_after_ms = excluded.reset_after_ms`,
          ).bind(resetAfterMs),
          env.DB.prepare('DELETE FROM sync_status'),
        ]);

        let resynced = false;
        let syncWarning: string | null = null;
        if (shouldResync) {
          try {
            await syncLibreLiveOnly(env);
            await recordSyncStatus(env.DB, true);
            resynced = true;
          } catch (err: any) {
            syncWarning = err?.message || String(err);
            await recordSyncStatus(env.DB, false, syncWarning);
          }
        }

        return jsonResponse({
          ok: true,
          deletedRows,
          resetAfterMs,
          resynced,
          syncWarning,
        });
      } catch (err: any) {
        return jsonResponse(
          { ok: false, error: err?.message || 'Unable to reset database.' },
          500,
        );
      }
    }

    if (url.pathname === '/api/readings' && request.method === 'GET') {
      const MAX_SPAN_MS = 365 * 86400_000;
      const nowMs = Date.now();
      const days = clampInt(url.searchParams.get('days'), 30, 1, 365);
      let fromMs = clampInt(
        url.searchParams.get('from'),
        nowMs - days * 86400_000,
        0,
        nowMs + 86400_000,
      );
      let toMs = clampInt(
        url.searchParams.get('to'),
        nowMs,
        0,
        nowMs + 86400_000,
      );
      if (fromMs > toMs) {
        const tmp = fromMs;
        fromMs = toMs;
        toMs = tmp;
      }
      if (toMs - fromMs > MAX_SPAN_MS) {
        fromMs = toMs - MAX_SPAN_MS;
      }

      const [rows, cache] = await Promise.all([
        env.DB.prepare(
          'SELECT timestamp_ms, value_mg_dl, trend_arrow FROM readings WHERE timestamp_ms >= ? AND timestamp_ms <= ? ORDER BY timestamp_ms DESC LIMIT 110001',
        )
          .bind(fromMs, toMs)
          .all<{
            timestamp_ms: number;
            value_mg_dl: number;
            trend_arrow: number | null;
          }>(),
        env.DB.prepare(
          'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
        ).first<{ patient_name: string | null; updated_at: number | null }>(),
      ]);

      const rawResults = rows.results || [];
      const truncated = rawResults.length > 110000;
      const boundedRows = (truncated ? rawResults.slice(0, 110000) : rawResults)
        .slice()
        .reverse();

      return jsonResponse(
        {
          ok: true,
          patientName:
            cleanPatientName(cache?.patient_name) ||
            cleanPatientName(env.PATIENT_NAME) ||
            null,
          lastSyncMs: cache?.updated_at ?? null,
          truncated,
          count: boundedRows.length,
          readings: boundedRows.map((r) => ({
            timestampMs: r.timestamp_ms,
            valueMgDl: r.value_mg_dl,
            trendArrow: r.trend_arrow ?? undefined,
            source: 'cloud',
          })),
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    if (url.pathname === '/' && request.method === 'GET') {
      await ensureAuxTables(env.DB);
      const days = clampInt(url.searchParams.get('days'), 14, 1, 365);

      const [settings, prefs, syncStatBefore] = await Promise.all([
        env.DB.prepare(
          'SELECT urgent_low, target_low, target_high, urgent_high, patient_name FROM settings WHERE id = 1',
        ).first<{
          urgent_low: number;
          target_low: number;
          target_high: number;
          urgent_high: number;
          patient_name: string | null;
        }>(),
        readUserPrefs(env.DB),
        readSyncStatus(env.DB),
      ]);

      const lang =
        url.searchParams.get('lang') ||
        prefs?.lang ||
        sanitizeSecret(env.DEFAULT_LANG, true) ||
        detectLangFromHeader(request.headers.get('Accept-Language')) ||
        'en';
      const unit = normalizeUnit(
        url.searchParams.get('unit') ||
          prefs?.unit ||
          sanitizeSecret(env.DEFAULT_UNIT, true) ||
          'mg/dL',
      );
      const explicitTz =
        url.searchParams.get('tz') ||
        prefs?.timezone ||
        sanitizeSecret(env.TIMEZONE, true) ||
        '';
      const tzIsDefault = !explicitTz.trim();
      const timeZone = normalizeTimeZone(explicitTz || 'UTC');

      const defULow = clampInt(settings?.urgent_low, 54, 30, 120);
      const defLow = clampInt(settings?.target_low, 70, 40, 150);
      const defHigh = clampInt(settings?.target_high, 180, 120, 400);
      const defUHigh = clampInt(settings?.urgent_high, 250, 150, 500);
      const validDefaults =
        defULow < defLow && defLow < defHigh && defHigh < defUHigh
          ? { uLow: defULow, low: defLow, high: defHigh, uHigh: defUHigh }
          : { uLow: 54, low: 70, high: 180, uHigh: 250 };

      let urgentLow = clampInt(url.searchParams.get('ulow'), validDefaults.uLow, 30, 120);
      let targetLow = clampInt(url.searchParams.get('low'), validDefaults.low, 40, 150);
      let targetHigh = clampInt(url.searchParams.get('high'), validDefaults.high, 120, 400);
      let urgentHigh = clampInt(url.searchParams.get('uhigh'), validDefaults.uHigh, 150, 500);
      if (!(urgentLow < targetLow && targetLow < targetHigh && targetHigh < urgentHigh)) {
        urgentLow = validDefaults.uLow;
        targetLow = validDefaults.low;
        targetHigh = validDefaults.high;
        urgentHigh = validDefaults.uHigh;
      }

      let initialSyncError: string | null = null;
      let syncStat = syncStatBefore;
      const elapsedSinceSyncMs = Date.now() - (syncStatBefore?.last_ok_ms ?? 0);
      const syncFreshWindowMs = days > 30 ? 5 * 60_000 : 25_000;
      if (elapsedSinceSyncMs >= syncFreshWindowMs) {
        try {
          if (syncStatBefore?.last_ok_ms && elapsedSinceSyncMs < 5 * 60_000) {
            await syncLibreLiveOnly(env);
          } else {
            await syncLibreReadings(env);
          }
          await recordSyncStatus(env.DB, true);
          syncStat = {
            last_ok_ms: Date.now(),
            last_err_ms: null,
            last_error: null,
          };
        } catch (err: any) {
          initialSyncError = err?.message || String(err);
          console.error('Sync on GET / failed:', initialSyncError);
          await recordSyncStatus(env.DB, false, initialSyncError);
        }
      }

      // Compute time window AFTER sync so newly synced readings are included
      const nowMs = Date.now();
      const toMs = nowMs + 60_000;
      const fromMs = nowMs - days * 86400_000;

      // For >30 day windows, downsample in SQLite to 5-min buckets to stay well within Cloudflare Free Tier 10ms CPU
      const readingsStatement =
        days > 30
          ? env.DB.prepare(
              `SELECT MAX(?, (timestamp_ms / 300000) * 300000) AS timestamp_ms,
                      CAST(ROUND(AVG(value_mg_dl)) AS INTEGER) AS value_mg_dl
               FROM readings
               WHERE timestamp_ms >= ? AND timestamp_ms <= ?
               GROUP BY timestamp_ms / 300000
               ORDER BY timestamp_ms ASC`,
            ).bind(fromMs, fromMs, toMs)
          : env.DB.prepare(
              'SELECT timestamp_ms, value_mg_dl FROM readings WHERE timestamp_ms >= ? AND timestamp_ms <= ? ORDER BY timestamp_ms ASC',
            ).bind(fromMs, toMs);

      const [rows, cache] = await Promise.all([
        readingsStatement.all<{
          timestamp_ms: number;
          value_mg_dl: number;
        }>(),
        env.DB.prepare(
          'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
        ).first<{ patient_name: string | null; updated_at: number | null }>(),
      ]);

      const liveSnapshot = await buildLiveSnapshot(env, lang, initialSyncError, {
        cache,
        settings,
        syncStat,
      });

      const queryPatient = cleanPatientName(url.searchParams.get('patient'));
      const patientName =
        queryPatient ||
        cleanPatientName(settings?.patient_name) ||
        cleanPatientName(env.PATIENT_NAME) ||
        cleanPatientName(cache?.patient_name) ||
        getReportStrings(lang).defaultPatient;

      const rawRows = rows.results || [];
      const mappedReadings = new Array<{ timestampMs: number; valueMgDl: number }>(
        rawRows.length,
      );
      for (let i = 0; i < rawRows.length; i++) {
        mappedReadings[i] = {
          timestampMs: rawRows[i].timestamp_ms,
          valueMgDl: rawRows[i].value_mg_dl,
        };
      }

      const html = generateDoctorReportHtml({
        patientName,
        readings: mappedReadings,
        thresholds: { urgentLow, targetLow, targetHigh, urgentHigh },
        days,
        fromMs,
        toMs,
        lang,
        unit,
        timeZone,
        liveSnapshot,
        interactiveControls: {
          lastSyncMs: syncStat?.last_ok_ms ?? cache?.updated_at ?? null,
          lastError: initialSyncError ?? syncStat?.last_error ?? null,
          tzIsDefault,
        },
      });

      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          ...securityHeaders(),
          ...htmlCspHeader(),
        },
      });
    }

    return new Response('Not Found', {
      status: 404,
      headers: securityHeaders(),
    });
  },
};
