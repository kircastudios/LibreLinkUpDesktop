export interface GlucoseReading {
  timestampMs: number;
  valueMgDl: number;
  trendArrow?: number;
  factoryTs?: string;
  localTs?: string;
  patientId?: string;
}

export interface LibreEnv {
  DB: D1Database;
  LIBRE_EMAIL: string;
  LIBRE_PASSWORD: string;
  LIBRE_REGION?: string;
  LIBRE_VERSION?: string;
  REPORT_SECRET?: string;
  PATIENT_NAME?: string;
  DEFAULT_LANG?: string;
  DEFAULT_UNIT?: string;
  TIMEZONE?: string;
}

export const VALID_REGIONS = new Set([
  'ae',
  'ap',
  'au',
  'ca',
  'de',
  'eu',
  'eu2',
  'fr',
  'jp',
  'la',
  'us',
  'global',
]);

const DEFAULT_LLU_VERSION = '4.16.0';
const LLU_PRODUCT = 'llu.android';

function makeCommonHeaders(version?: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    'User-Agent': 'okhttp/4.12.0',
    product: LLU_PRODUCT,
    version: sanitizeSecret(version, true) || DEFAULT_LLU_VERSION,
    Pragma: 'no-cache',
    'Cache-Control': 'no-cache',
  };
}

export function sanitizeSecret(raw?: string, trimSpaces = true): string {
  if (!raw) return '';
  const noNewlines = raw.replace(/\r?\n/g, '');
  return trimSpaces ? noNewlines.trim() : noNewlines;
}

export function getBaseUrl(region: string): string {
  const clean = (region || 'global').toLowerCase().trim();
  if (!clean || clean === 'global' || !VALID_REGIONS.has(clean)) {
    return 'https://api.libreview.io/llu';
  }
  return `https://api-${clean}.libreview.io/llu`;
}

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await sha256Bytes(input);
  return Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function extractRegionFromJwt(token?: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const json = atob(b64 + pad);
    const payload = JSON.parse(json) as { region?: string };
    const region = payload?.region?.toLowerCase();
    if (region && VALID_REGIONS.has(region) && region !== 'global') {
      return region;
    }
  } catch {
    return null;
  }
  return null;
}

export function extractExpFromJwt(token?: string | null): number {
  if (!token) return 0;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(b64 + pad)) as { exp?: number };
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export function extractMgDl(pt: any): number | null {
  if (!pt || typeof pt !== 'object') return null;
  if (pt.ValueInMgPerDl !== undefined && pt.ValueInMgPerDl !== null) {
    const v = Number(pt.ValueInMgPerDl);
    return Number.isFinite(v) && v > 0 && v <= 1000 ? v : null;
  }
  if (pt.Value !== undefined && pt.Value !== null) {
    const raw = Number(pt.Value);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    // GlucoseUnits === 0 denotes mmol/L, GlucoseUnits === 1 denotes mg/dL in Abbott LibreView API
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

    // LibreView FactoryTimestamp is always UTC: M/D/YYYY h:mm:ss AM/PM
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

      return assumeUtc
        ? Date.UTC(year, month - 1, day, hour, minute, second)
        : new Date(year, month - 1, day, hour, minute, second).getTime();
    }

    if (s.includes('-')) {
      const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
      const normalized = s.includes('T') ? s : s.replace(' ', 'T');
      const candidate = hasTz || !assumeUtc ? normalized : `${normalized}Z`;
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

interface LoginResult {
  token: string;
  accountId: string;
  region: string;
  expiresAt: number;
}

async function loginToLibre(
  email: string,
  password: string,
  preferredRegion?: string,
  lluVersion?: string,
): Promise<LoginResult> {
  let activeRegion = (preferredRegion || 'global').toLowerCase().trim();
  if (!VALID_REGIONS.has(activeRegion)) activeRegion = 'global';

  const baseHeaders = {
    'Content-Type': 'application/json',
    ...makeCommonHeaders(lluVersion),
  };

  const doLogin = async (region: string) => {
    const res = await fetch(`${getBaseUrl(region)}/auth/login`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `LibreLinkUp login HTTP ${res.status}: ${text.slice(0, 200)}`,
      );
    }
    try {
      return JSON.parse(text) as any;
    } catch {
      throw new Error(
        `LibreLinkUp login non-JSON response: ${text.slice(0, 200)}`,
      );
    }
  };

  let data = await doLogin(activeRegion);
  if (data?.status === 2) {
    throw new Error(
      'LibreLinkUp authentication rejected (status=2): invalid LIBRE_EMAIL or LIBRE_PASSWORD.',
    );
  }
  if (data?.status === 4) {
    throw new Error(
      'LibreLinkUp terms acceptance required (status=4): sign in to the official mobile app and accept the updated terms.',
    );
  }
  if (data?.status !== 0) {
    throw new Error(
      `LibreLinkUp login error status=${data?.status}: ${data?.error?.message || 'unknown'}`,
    );
  }

  if (
    (data?.data?.redirect && data?.data?.region) ||
    (!data?.data?.authTicket?.token && data?.data?.region)
  ) {
    const redirected = String(data.data.region).toLowerCase().trim();
    if (VALID_REGIONS.has(redirected)) {
      activeRegion = redirected;
      data = await doLogin(activeRegion);
      if (data?.status !== 0) {
        throw new Error(
          `LibreLinkUp redirected login error status=${data?.status}: ${data?.error?.message || 'unknown'}`,
        );
      }
    }
  }

  const token: string | undefined = data?.data?.authTicket?.token;
  const accountId: string | undefined = data?.data?.user?.id;
  if (!token || !accountId) {
    throw new Error('LibreLinkUp login response missing token or user.id');
  }

  const jwtRegion = extractRegionFromJwt(token);
  const respRegion = data?.data?.region?.toLowerCase();
  const userCountry = data?.data?.user?.country?.toLowerCase();

  let finalRegion = 'global';
  if (respRegion && VALID_REGIONS.has(respRegion) && respRegion !== 'global') {
    finalRegion = respRegion;
  } else if (jwtRegion) {
    finalRegion = jwtRegion;
  } else if (VALID_REGIONS.has(activeRegion) && activeRegion !== 'global') {
    finalRegion = activeRegion;
  } else if (
    userCountry &&
    VALID_REGIONS.has(userCountry) &&
    userCountry !== 'global'
  ) {
    finalRegion = userCountry;
  }

  const expFromTicket =
    typeof data?.data?.authTicket?.expires === 'number'
      ? data.data.authTicket.expires * 1000
      : 0;
  const expFromJwt = extractExpFromJwt(token);
  const expiresAt = Math.max(expFromTicket, expFromJwt, Date.now() + 3600_000);

  return { token, accountId, region: finalRegion, expiresAt };
}

export async function ensureResetAfterColumn(db: D1Database): Promise<void> {
  try {
    await db
      .prepare(
        'CREATE TABLE IF NOT EXISTS user_prefs (id INTEGER PRIMARY KEY CHECK (id = 1), lang TEXT, unit TEXT, timezone TEXT, reset_after_ms INTEGER)',
      )
      .run();
  } catch {
    // ignore
  }
  try {
    await db
      .prepare('ALTER TABLE user_prefs ADD COLUMN reset_after_ms INTEGER')
      .run();
  } catch {
    // column already exists
  }
}

export async function readResetAfterMs(db: D1Database): Promise<number> {
  try {
    const row = await db
      .prepare('SELECT reset_after_ms FROM user_prefs WHERE id = 1')
      .first<{ reset_after_ms: number | null }>();
    const v = Number(row?.reset_after_ms ?? 0);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export async function syncLibreReadings(env: LibreEnv): Promise<{
  insertedOrUpdated: number;
  latestValueMgDl: number | null;
  latestTimestampMs: number | null;
  patientName: string | null;
  region: string;
}> {
  const email = sanitizeSecret(env.LIBRE_EMAIL, true);
  const password = sanitizeSecret(env.LIBRE_PASSWORD, false);
  const preferredRegion = sanitizeSecret(env.LIBRE_REGION, true);
  const lluVersion = sanitizeSecret(env.LIBRE_VERSION, true) || DEFAULT_LLU_VERSION;

  if (!email || !password) {
    throw new Error('LIBRE_EMAIL or LIBRE_PASSWORD secret is not configured');
  }

  const now = Date.now();
  const credFingerprint = (
    await sha256Hex(`${email.toLowerCase()}|${preferredRegion.toLowerCase()}`)
  ).slice(0, 16);

  let cached = await env.DB.prepare(
    'SELECT token, account_id, region, patient_id, patient_name, expires_at FROM auth_cache WHERE id = 1',
  ).first<{
    token: string;
    account_id: string;
    region: string;
    patient_id: string | null;
    patient_name: string | null;
    expires_at: number;
  }>();

  // Check if credentials/region changed via lightweight metadata table so secret rotation invalidates 6-month cached JWT
  let storedCredFp: string | null = null;
  try {
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS auth_meta (id INTEGER PRIMARY KEY CHECK (id = 1), cred_fp TEXT)',
    ).run();
    const row = await env.DB.prepare(
      'SELECT cred_fp FROM auth_meta WHERE id = 1',
    ).first<{ cred_fp: string | null }>();
    storedCredFp = row?.cred_fp ?? null;
  } catch {
    storedCredFp = null;
  }

  let authCacheDirty = false;
  if (
    !cached ||
    cached.expires_at < now + 10 * 60 * 1000 ||
    (storedCredFp && storedCredFp !== credFingerprint)
  ) {
    const fresh = await loginToLibre(
      email,
      password,
      preferredRegion || cached?.region || 'global',
      lluVersion,
    );
    await env.DB.prepare(
      `INSERT INTO auth_cache (id, token, account_id, region, patient_id, patient_name, expires_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         token = excluded.token,
         account_id = excluded.account_id,
         region = excluded.region,
         expires_at = excluded.expires_at,
         updated_at = excluded.updated_at`,
    )
      .bind(
        fresh.token,
        fresh.accountId,
        fresh.region,
        cached?.patient_id ?? null,
        cached?.patient_name ?? null,
        fresh.expiresAt,
        now,
      )
      .run();
    try {
      await env.DB.prepare(
        `INSERT INTO auth_meta (id, cred_fp) VALUES (1, ?)
         ON CONFLICT(id) DO UPDATE SET cred_fp = excluded.cred_fp`,
      )
        .bind(credFingerprint)
        .run();
    } catch {
      // ignore meta failure
    }

    cached = {
      token: fresh.token,
      account_id: fresh.accountId,
      region: fresh.region,
      patient_id: cached?.patient_id ?? null,
      patient_name: cached?.patient_name ?? null,
      expires_at: fresh.expiresAt,
    };
  } else if (!storedCredFp) {
    try {
      await env.DB.prepare(
        `INSERT INTO auth_meta (id, cred_fp) VALUES (1, ?)
         ON CONFLICT(id) DO UPDATE SET cred_fp = excluded.cred_fp`,
      )
        .bind(credFingerprint)
        .run();
    } catch {
      // ignore
    }
  }

  const makeAuthHeaders = async (token: string, accountId: string) => ({
    ...makeCommonHeaders(lluVersion),
    Authorization: `Bearer ${token}`,
    'Account-Id': await sha256Hex(accountId),
  });

  const fetchJson = async (url: string, headers: Record<string, string>) => {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = { rawText: text.slice(0, 200) };
    }
    return { status: res.status, ok: res.ok, body, rawText: text.slice(0, 200) };
  };

  let headers = await makeAuthHeaders(cached.token, cached.account_id);
  let activeRegion = cached.region;

  const reAuthAndFetchConnections = async (targetRegion: string) => {
    const fresh = await loginToLibre(email, password, targetRegion, lluVersion);
    activeRegion = fresh.region;
    cached!.token = fresh.token;
    cached!.account_id = fresh.accountId;
    cached!.region = fresh.region;
    cached!.expires_at = fresh.expiresAt;
    authCacheDirty = true;
    await env.DB.prepare(
      'UPDATE auth_cache SET token = ?, account_id = ?, region = ?, expires_at = ?, updated_at = ? WHERE id = 1',
    )
      .bind(
        fresh.token,
        fresh.accountId,
        fresh.region,
        fresh.expiresAt,
        Date.now(),
      )
      .run();
    headers = await makeAuthHeaders(fresh.token, fresh.accountId);
    return fetchJson(`${getBaseUrl(activeRegion)}/connections`, headers);
  };

  let connRes = await fetchJson(
    `${getBaseUrl(activeRegion)}/connections`,
    headers,
  );

  // Follow regional redirect first if Abbott responds with redirect on /connections
  if (connRes.body?.data?.redirect && connRes.body?.data?.region) {
    const redirected = String(connRes.body.data.region).toLowerCase().trim();
    if (VALID_REGIONS.has(redirected)) {
      activeRegion = redirected;
      authCacheDirty = true;
      connRes = await fetchJson(
        `${getBaseUrl(activeRegion)}/connections`,
        headers,
      );
    }
  }

  // Re-authenticate on 401/403 (both initial and post-redirect)
  if (connRes.status === 401 || connRes.status === 403) {
    connRes = await reAuthAndFetchConnections(preferredRegion || activeRegion);
    if (connRes.body?.data?.redirect && connRes.body?.data?.region) {
      const redirected = String(connRes.body.data.region).toLowerCase().trim();
      if (VALID_REGIONS.has(redirected)) {
        activeRegion = redirected;
        authCacheDirty = true;
        connRes = await fetchJson(
          `${getBaseUrl(activeRegion)}/connections`,
          headers,
        );
      }
    }
  }

  if (!connRes.ok) {
    if (connRes.status === 429 || connRes.status === 430) {
      throw new Error(`RATE_LIMITED: LibreLinkUp /connections HTTP ${connRes.status}`);
    }
    throw new Error(
      `LibreLinkUp /connections HTTP ${connRes.status}: ${connRes.rawText}`,
    );
  }
  if (connRes.body?.status === 4) {
    throw new Error(
      'LibreLinkUp terms acceptance required (status=4): open the official LibreLinkUp mobile app and accept the updated terms.',
    );
  }

  const rawList = Array.isArray(connRes.body?.data) ? connRes.body.data : [];
  const list = rawList.filter((c: any) => typeof c?.patientId === 'string' && c.patientId.trim().length > 0);
  if (list.length === 0) {
    throw new Error(
      `No active LibreLinkUp follower connections found (region=${activeRegion}, status=${connRes.body?.status}). Ensure you are using the follower account email and have accepted the invitation.`,
    );
  }

  // Prefer connections that already have an active glucoseMeasurement; allow matching by configured/saved patient name
  let savedPatientName = '';
  try {
    const sRow = await env.DB.prepare('SELECT patient_name FROM settings WHERE id = 1').first<{ patient_name: string | null }>();
    savedPatientName = sanitizeSecret(sRow?.patient_name ?? undefined, true).toLowerCase();
  } catch {
    savedPatientName = '';
  }
  const configuredName =
    savedPatientName || sanitizeSecret(env.PATIENT_NAME, true).toLowerCase();
  let conn = list.find((c: any) => Boolean(c?.glucoseMeasurement)) || list[0];
  if (list.length > 1 && configuredName) {
    const matched = list.find((c: any) =>
      [c.firstName, c.lastName]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(configuredName),
    );
    if (matched) conn = matched;
  }
  const patientId: string = conn.patientId;
  const patientName: string =
    [conn.firstName, conn.lastName].filter(Boolean).join(' ').trim() ||
    cached.patient_name ||
    sanitizeSecret(env.PATIENT_NAME, true) ||
    'Patient';

  const graphRes = await fetchJson(
    `${getBaseUrl(activeRegion)}/connections/${patientId}/graph`,
    headers,
  );
  if (!graphRes.ok || graphRes.body?.status !== 0) {
    if (graphRes.status === 429 || graphRes.status === 430) {
      throw new Error(`RATE_LIMITED: LibreLinkUp /graph HTTP ${graphRes.status}`);
    }
    throw new Error(
      `Failed to fetch graph data (HTTP ${graphRes.status}): ${graphRes.rawText}`,
    );
  }

  if (
    authCacheDirty ||
    cached.region !== activeRegion ||
    cached.patient_id !== patientId ||
    cached.patient_name !== patientName
  ) {
    await env.DB.prepare(
      'UPDATE auth_cache SET token = ?, account_id = ?, region = ?, patient_id = ?, patient_name = ?, expires_at = ?, updated_at = ? WHERE id = 1',
    )
      .bind(
        cached.token,
        cached.account_id,
        activeRegion,
        patientId,
        patientName,
        cached.expires_at,
        Date.now(),
      )
      .run();
  }

  const rawPoints: any[] = [];
  if (Array.isArray(graphRes.body?.data?.graphData)) {
    rawPoints.push(...graphRes.body.data.graphData);
  }
  const current = graphRes.body?.data?.connection?.glucoseMeasurement;
  if (current) {
    rawPoints.push(current);
  }

  const resetAfterMs = await readResetAfterMs(env.DB);
  const byTs = new Map<number, GlucoseReading>();
  for (const pt of rawPoints) {
    const val = extractMgDl(pt);
    if (val === null) continue;
    const tsMs = parseLibreTimestamp(pt?.FactoryTimestamp, pt?.Timestamp);
    if (!tsMs) continue;
    if (resetAfterMs > 0 && tsMs <= resetAfterMs) continue;
    const prev = byTs.get(tsMs);
    const trend =
      typeof pt?.TrendArrow === 'number' ? pt.TrendArrow : prev?.trendArrow;
    byTs.set(tsMs, {
      timestampMs: tsMs,
      valueMgDl: Math.round(val),
      trendArrow: trend,
      factoryTs: pt?.FactoryTimestamp || undefined,
      localTs: pt?.Timestamp || undefined,
      patientId,
    });
  }

  const readings = Array.from(byTs.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );

  if (readings.length > 0) {
    // Conditional WHERE skips rewriting unchanged rows, cutting D1 rows_written by >95%
    const stmt = env.DB.prepare(
      `INSERT INTO readings (timestamp_ms, value_mg_dl, trend_arrow, factory_ts, local_ts, patient_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(timestamp_ms) DO UPDATE SET
         value_mg_dl = excluded.value_mg_dl,
         trend_arrow = COALESCE(excluded.trend_arrow, readings.trend_arrow),
         factory_ts = COALESCE(excluded.factory_ts, readings.factory_ts),
         local_ts = COALESCE(excluded.local_ts, readings.local_ts)
       WHERE readings.value_mg_dl != excluded.value_mg_dl
          OR (excluded.trend_arrow IS NOT NULL AND readings.trend_arrow IS NOT excluded.trend_arrow)`,
    );
    const createdAt = Date.now();
    for (let i = 0; i < readings.length; i += 80) {
      const chunk = readings.slice(i, i + 80);
      await env.DB.batch(
        chunk.map((r) =>
          stmt.bind(
            r.timestampMs,
            r.valueMgDl,
            r.trendArrow ?? null,
            r.factoryTs ?? null,
            r.localTs ?? null,
            r.patientId ?? null,
            createdAt,
          ),
        ),
      );
    }
  }

  const latest = readings[readings.length - 1];
  return {
    insertedOrUpdated: readings.length,
    latestValueMgDl: latest?.valueMgDl ?? null,
    latestTimestampMs: latest?.timestampMs ?? null,
    patientName,
    region: activeRegion,
  };
}

/**
 * Lightweight 1-request (~1 KB) live sync via /connections.
 * Avoids fetching the 12-hour /graph payload and upserts at most 1 row into D1.
 * Falls back cleanly to full syncLibreReadings on missing/expired auth or redirects.
 */
export async function syncLibreLiveOnly(env: LibreEnv): Promise<{
  insertedOrUpdated: number;
  latestValueMgDl: number | null;
  latestTimestampMs: number | null;
  patientName: string | null;
  region: string;
}> {
  const lluVersion = sanitizeSecret(env.LIBRE_VERSION, true) || DEFAULT_LLU_VERSION;
  const cached = await env.DB.prepare(
    'SELECT token, account_id, region, patient_id, patient_name, expires_at FROM auth_cache WHERE id = 1',
  ).first<{
    token: string;
    account_id: string;
    region: string;
    patient_id: string | null;
    patient_name: string | null;
    expires_at: number;
  }>();

  const now = Date.now();
  if (!cached || !cached.token || !cached.account_id || cached.expires_at < now + 10 * 60 * 1000) {
    return syncLibreReadings(env);
  }

  const headers: Record<string, string> = {
    ...makeCommonHeaders(lluVersion),
    Authorization: `Bearer ${cached.token}`,
    'Account-Id': await sha256Hex(cached.account_id),
  };

  const res = await fetch(`${getBaseUrl(cached.region)}/connections`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(8_000),
  });

  if (res.status === 429 || res.status === 430) {
    throw new Error(`RATE_LIMITED: LibreLinkUp /connections HTTP ${res.status}`);
  }
  if (res.status === 401 || res.status === 403) {
    return syncLibreReadings(env);
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`LibreLinkUp live /connections HTTP ${res.status}: ${text.slice(0, 160)}`);
  }

  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`LibreLinkUp live non-JSON response: ${text.slice(0, 160)}`);
  }

  if (body?.data?.redirect && body?.data?.region) {
    return syncLibreReadings(env);
  }

  const rawList = Array.isArray(body?.data) ? body.data : [];
  const list = rawList.filter((c: any) => typeof c?.patientId === 'string' && c.patientId.trim().length > 0);
  if (list.length === 0) {
    return syncLibreReadings(env);
  }

  const conn =
    (cached.patient_id && list.find((c: any) => c.patientId === cached.patient_id)) ||
    list.find((c: any) => Boolean(c?.glucoseMeasurement)) ||
    list[0];

  const pt = conn?.glucoseMeasurement;
  const val = extractMgDl(pt);
  const tsMs = pt ? parseLibreTimestamp(pt?.FactoryTimestamp, pt?.Timestamp) : null;
  const resetAfterMs = await readResetAfterMs(env.DB);

  const patientName =
    [conn?.firstName, conn?.lastName].filter(Boolean).join(' ').trim() ||
    cached.patient_name ||
    sanitizeSecret(env.PATIENT_NAME, true) ||
    'Patient';

  if (val !== null && tsMs && (resetAfterMs <= 0 || tsMs > resetAfterMs)) {
    const trend = typeof pt?.TrendArrow === 'number' ? pt.TrendArrow : null;
    await env.DB.prepare(
      `INSERT INTO readings (timestamp_ms, value_mg_dl, trend_arrow, factory_ts, local_ts, patient_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(timestamp_ms) DO UPDATE SET
         value_mg_dl = excluded.value_mg_dl,
         trend_arrow = COALESCE(excluded.trend_arrow, readings.trend_arrow),
         factory_ts = COALESCE(excluded.factory_ts, readings.factory_ts),
         local_ts = COALESCE(excluded.local_ts, readings.local_ts)
       WHERE readings.value_mg_dl != excluded.value_mg_dl
          OR (excluded.trend_arrow IS NOT NULL AND readings.trend_arrow IS NOT excluded.trend_arrow)`,
    )
      .bind(
        tsMs,
        Math.round(val),
        trend,
        pt?.FactoryTimestamp || null,
        pt?.Timestamp || null,
        conn.patientId,
        Date.now(),
      )
      .run();

    return {
      insertedOrUpdated: 1,
      latestValueMgDl: Math.round(val),
      latestTimestampMs: tsMs,
      patientName,
      region: cached.region,
    };
  }

  return {
    insertedOrUpdated: 0,
    latestValueMgDl: val !== null ? Math.round(val) : null,
    latestTimestampMs: tsMs,
    patientName,
    region: cached.region,
  };
}
