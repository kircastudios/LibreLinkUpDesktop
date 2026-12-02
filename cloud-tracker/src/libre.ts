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
    // GlucoseUnits === 0 denotes mmol/L in Abbott LibreView API
    const mgdl = pt.GlucoseUnits === 0 || raw < 35 ? raw * 18.0182 : raw;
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

      return Date.UTC(year, month - 1, day, hour, minute, second);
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

  if (!cached || cached.expires_at < now + 10 * 60 * 1000) {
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

    cached = {
      token: fresh.token,
      account_id: fresh.accountId,
      region: fresh.region,
      patient_id: cached?.patient_id ?? null,
      patient_name: cached?.patient_name ?? null,
      expires_at: fresh.expiresAt,
    };
  }

  const makeAuthHeaders = async (token: string, accountId: string) => ({
    ...makeCommonHeaders(lluVersion),
    Authorization: `Bearer ${token}`,
    'Account-Id': await sha256Hex(accountId),
  });

  const fetchJson = async (url: string, headers: Record<string, string>) => {
    const res = await fetch(url, { method: 'GET', headers });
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

  let connRes = await fetchJson(
    `${getBaseUrl(activeRegion)}/connections`,
    headers,
  );

  if (connRes.status === 401 || connRes.status === 403) {
    const fresh = await loginToLibre(
      email,
      password,
      preferredRegion || activeRegion,
      lluVersion,
    );
    activeRegion = fresh.region;
    cached.token = fresh.token;
    cached.account_id = fresh.accountId;
    cached.region = fresh.region;
    cached.expires_at = fresh.expiresAt;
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
    connRes = await fetchJson(
      `${getBaseUrl(activeRegion)}/connections`,
      headers,
    );
  }

  if (connRes.body?.data?.redirect && connRes.body?.data?.region) {
    const redirected = String(connRes.body.data.region).toLowerCase().trim();
    if (VALID_REGIONS.has(redirected)) {
      activeRegion = redirected;
      connRes = await fetchJson(
        `${getBaseUrl(activeRegion)}/connections`,
        headers,
      );
    }
  }

  if (!connRes.ok) {
    throw new Error(
      `LibreLinkUp /connections HTTP ${connRes.status}: ${connRes.rawText}`,
    );
  }

  const list = Array.isArray(connRes.body?.data) ? connRes.body.data : [];
  if (list.length === 0) {
    throw new Error(
      `No LibreLinkUp follower connections found (region=${activeRegion}, status=${connRes.body?.status}). Ensure you are using the follower account email.`,
    );
  }

  let conn = list[0];
  const configuredName = sanitizeSecret(env.PATIENT_NAME, true).toLowerCase();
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
    env.PATIENT_NAME ||
    'Patient';

  const graphRes = await fetchJson(
    `${getBaseUrl(activeRegion)}/connections/${patientId}/graph`,
    headers,
  );
  if (!graphRes.ok || graphRes.body?.status !== 0) {
    throw new Error(
      `Failed to fetch graph data (HTTP ${graphRes.status}): ${graphRes.rawText}`,
    );
  }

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

  const rawPoints: any[] = [];
  if (Array.isArray(graphRes.body?.data?.graphData)) {
    rawPoints.push(...graphRes.body.data.graphData);
  }
  const current = graphRes.body?.data?.connection?.glucoseMeasurement;
  if (current) {
    rawPoints.push(current);
  }

  const byTs = new Map<number, GlucoseReading>();
  for (const pt of rawPoints) {
    const val = extractMgDl(pt);
    if (val === null) continue;
    const tsMs = parseLibreTimestamp(pt?.FactoryTimestamp, pt?.Timestamp);
    if (!tsMs) continue;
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
    const stmt = env.DB.prepare(
      `INSERT INTO readings (timestamp_ms, value_mg_dl, trend_arrow, factory_ts, local_ts, patient_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(timestamp_ms) DO UPDATE SET
         value_mg_dl = excluded.value_mg_dl,
         trend_arrow = COALESCE(excluded.trend_arrow, readings.trend_arrow),
         factory_ts = COALESCE(excluded.factory_ts, readings.factory_ts),
         local_ts = COALESCE(excluded.local_ts, readings.local_ts)`,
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
