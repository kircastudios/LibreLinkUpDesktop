import {
  LibreEnv,
  sanitizeSecret,
  sha256Bytes,
  syncLibreReadings,
} from './libre';
import {
  formatZonedDateTime,
  generateDoctorReportHtml,
  getTrendMeta,
  LiveSnapshot,
  normalizeTimeZone,
  normalizeUnit,
} from './reportHtml';
import { getReportStrings, SUPPORTED_REPORT_LANGS } from './reportI18n';

const SUPPORTED_LANG_SET = new Set(SUPPORTED_REPORT_LANGS.map((l) => l.code));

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
  const bearer = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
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
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

async function ensureAuxTables(db: D1Database) {
  await db.batch([
    db.prepare(
      'CREATE TABLE IF NOT EXISTS sync_status (id INTEGER PRIMARY KEY CHECK (id = 1), last_ok_ms INTEGER, last_err_ms INTEGER, last_error TEXT)',
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS user_prefs (id INTEGER PRIMARY KEY CHECK (id = 1), lang TEXT, unit TEXT, timezone TEXT)',
    ),
  ]);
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

async function buildLiveSnapshot(
  env: LibreEnv,
  lang: string,
  syncWarning?: string | null,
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

  const [countRow, cache, settings, syncStat] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) as total FROM readings').first<{
      total: number;
    }>(),
    env.DB.prepare(
      'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
    ).first<{ patient_name: string | null; updated_at: number | null }>(),
    env.DB.prepare('SELECT patient_name FROM settings WHERE id = 1').first<{
      patient_name: string | null;
    }>(),
    readSyncStatus(env.DB),
  ]);

  const patientName =
    settings?.patient_name ||
    env.PATIENT_NAME ||
    cache?.patient_name ||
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
    totalReadings: countRow?.total ?? rows.length,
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
          console.log('Scheduled LibreLinkUp sync OK:', JSON.stringify(res));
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
      const force = url.searchParams.get('force') === '1';
      const [syncStat, prefs] = await Promise.all([
        readSyncStatus(env.DB),
        readUserPrefs(env.DB),
      ]);
      const lang =
        url.searchParams.get('lang') ||
        prefs?.lang ||
        env.DEFAULT_LANG ||
        detectLangFromHeader(request.headers.get('Accept-Language')) ||
        'en';
      const timeZone = normalizeTimeZone(
        url.searchParams.get('tz') || prefs?.timezone || env.TIMEZONE || 'UTC',
      );
      const lastOk = syncStat?.last_ok_ms ?? 0;
      let syncWarning: string | null = null;

      if (force || Date.now() - lastOk >= 45_000) {
        try {
          await syncLibreReadings(env);
          await recordSyncStatus(env.DB, true);
        } catch (err: any) {
          syncWarning = err?.message || String(err);
          await recordSyncStatus(env.DB, false, syncWarning);
        }
      }

      const snapshot = await buildLiveSnapshot(env, lang, syncWarning);
      if (!snapshot) {
        return jsonResponse(
          { ok: false, error: syncWarning || 'No readings available yet' },
          500,
          { 'Cache-Control': 'no-store' },
        );
      }

      const s = getReportStrings(lang);
      return jsonResponse(
        {
          ok: true,
          ...snapshot,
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
          urgentLow?: number;
          targetLow?: number;
          targetHigh?: number;
          urgentHigh?: number;
          patientName?: string;
          lang?: string;
          unit?: string;
          timeZone?: string;
        };
        const uLow = Math.round(Number(body.urgentLow ?? 54));
        const low = Math.round(Number(body.targetLow ?? 70));
        const high = Math.round(Number(body.targetHigh ?? 180));
        const uHigh = Math.round(Number(body.urgentHigh ?? 250));
        const pName =
          typeof body.patientName === 'string' && body.patientName.trim()
            ? body.patientName.trim().slice(0, 80)
            : null;

        if (
          !Number.isFinite(uLow) ||
          !Number.isFinite(low) ||
          !Number.isFinite(high) ||
          !Number.isFinite(uHigh) ||
          !(uLow < low && low < high && high < uHigh)
        ) {
          return jsonResponse(
            {
              ok: false,
              error:
                'Invalid threshold order: Urgent Low < Low < High < Urgent High is required.',
            },
            400,
          );
        }

        await ensureAuxTables(env.DB);
        await env.DB.prepare(
          `INSERT INTO settings (id, urgent_low, target_low, target_high, urgent_high, patient_name)
           VALUES (1, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             urgent_low = excluded.urgent_low,
             target_low = excluded.target_low,
             target_high = excluded.target_high,
             urgent_high = excluded.urgent_high,
             patient_name = COALESCE(excluded.patient_name, settings.patient_name)`,
        )
          .bind(uLow, low, high, uHigh, pName)
          .run();

        const cleanLang = body.lang ? getReportStrings(body.lang).langCode : null;
        const cleanUnit = body.unit ? normalizeUnit(body.unit) : null;
        const cleanTz = body.timeZone ? normalizeTimeZone(body.timeZone) : null;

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

    if (url.pathname === '/api/readings' && request.method === 'GET') {
      const days = clampInt(url.searchParams.get('days'), 30, 1, 365);
      let fromMs = clampInt(
        url.searchParams.get('from'),
        Date.now() - days * 86400_000,
        0,
        Date.now() + 86400_000,
      );
      let toMs = clampInt(
        url.searchParams.get('to'),
        Date.now(),
        0,
        Date.now() + 86400_000,
      );
      if (fromMs > toMs) {
        const tmp = fromMs;
        fromMs = toMs;
        toMs = tmp;
      }

      const rows = await env.DB.prepare(
        'SELECT timestamp_ms, value_mg_dl, trend_arrow FROM readings WHERE timestamp_ms >= ? AND timestamp_ms <= ? ORDER BY timestamp_ms ASC',
      )
        .bind(fromMs, toMs)
        .all<{
          timestamp_ms: number;
          value_mg_dl: number;
          trend_arrow: number | null;
        }>();

      const cache = await env.DB.prepare(
        'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
      ).first<{ patient_name: string | null; updated_at: number | null }>();

      return jsonResponse(
        {
          ok: true,
          patientName: cache?.patient_name || env.PATIENT_NAME || null,
          lastSyncMs: cache?.updated_at ?? null,
          readings: (rows.results || []).map((r) => ({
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
      const days = clampInt(url.searchParams.get('days'), 14, 1, 365);
      const toMs = Date.now();
      const fromMs = toMs - days * 86400_000;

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
        env.DEFAULT_LANG ||
        detectLangFromHeader(request.headers.get('Accept-Language')) ||
        'en';
      const unit = normalizeUnit(
        url.searchParams.get('unit') ||
          prefs?.unit ||
          env.DEFAULT_UNIT ||
          'mg/dL',
      );
      const explicitTz =
        url.searchParams.get('tz') || prefs?.timezone || env.TIMEZONE || '';
      const tzIsDefault = !explicitTz.trim();
      const timeZone = normalizeTimeZone(explicitTz || 'UTC');

      const defULow = settings?.urgent_low ?? 54;
      const defLow = settings?.target_low ?? 70;
      const defHigh = settings?.target_high ?? 180;
      const defUHigh = settings?.urgent_high ?? 250;

      let urgentLow = clampInt(url.searchParams.get('ulow'), defULow, 30, 120);
      let targetLow = clampInt(url.searchParams.get('low'), defLow, 40, 150);
      let targetHigh = clampInt(url.searchParams.get('high'), defHigh, 120, 400);
      let urgentHigh = clampInt(url.searchParams.get('uhigh'), defUHigh, 150, 500);
      if (!(urgentLow < targetLow && targetLow < targetHigh && targetHigh < urgentHigh)) {
        urgentLow = defULow;
        targetLow = defLow;
        targetHigh = defHigh;
        urgentHigh = defUHigh;
      }

      let initialSyncError: string | null = null;
      if (Date.now() - (syncStatBefore?.last_ok_ms ?? 0) >= 45_000) {
        try {
          await syncLibreReadings(env);
          await recordSyncStatus(env.DB, true);
        } catch (err: any) {
          initialSyncError = err?.message || String(err);
          console.error('Sync on GET / failed:', initialSyncError);
          await recordSyncStatus(env.DB, false, initialSyncError);
        }
      }

      const [rows, syncStat, cache, liveSnapshot] = await Promise.all([
        env.DB.prepare(
          'SELECT timestamp_ms, value_mg_dl, trend_arrow FROM readings WHERE timestamp_ms >= ? AND timestamp_ms <= ? ORDER BY timestamp_ms ASC',
        )
          .bind(fromMs, toMs)
          .all<{
            timestamp_ms: number;
            value_mg_dl: number;
            trend_arrow: number | null;
          }>(),
        readSyncStatus(env.DB),
        env.DB.prepare(
          'SELECT patient_name, updated_at FROM auth_cache WHERE id = 1',
        ).first<{ patient_name: string | null; updated_at: number | null }>(),
        buildLiveSnapshot(env, lang, initialSyncError),
      ]);

      const queryPatient = url.searchParams.get('patient')?.trim();
      const patientName =
        queryPatient ||
        settings?.patient_name ||
        env.PATIENT_NAME ||
        cache?.patient_name ||
        getReportStrings(lang).defaultPatient;

      const html = generateDoctorReportHtml({
        patientName,
        readings: (rows.results || []).map((r) => ({
          timestampMs: r.timestamp_ms,
          valueMgDl: r.value_mg_dl,
          trendArrow: r.trend_arrow ?? undefined,
        })),
        thresholds: { urgentLow, targetLow, targetHigh, urgentHigh },
        days,
        fromMs,
        toMs,
        lang,
        unit,
        timeZone,
        liveSnapshot,
        interactiveControls: {
          secretKey: url.searchParams.get('key') || undefined,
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
        },
      });
    }

    return new Response('Not Found', {
      status: 404,
      headers: securityHeaders(),
    });
  },
};
