import axios from 'axios';
import { useAuthStore } from '@/stores/auth';
import { hash256 } from './utils';

const BASE_URL = 'https://api-COUNTRY_CODE.libreview.io/llu';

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

const LLU_HEADERS = {
  Accept: 'application/json',
  product: 'llu.android',
  version: '4.16.0',
  Pragma: 'no-cache',
  'Cache-Control': 'no-cache',
};

const getBaseUrl = (countryCode: string): string => {
  const clean = (countryCode || 'global').toLowerCase().trim();
  if (!clean || clean === 'global') {
    return BASE_URL.replace('-COUNTRY_CODE', '');
  }
  return BASE_URL.replace('COUNTRY_CODE', clean);
};

export function extractRegionFromJwt(token?: string | null): string | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const json =
      typeof atob === 'function'
        ? atob(b64 + pad)
        : Buffer.from(b64 + pad, 'base64').toString('utf8');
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

export function resolveEffectiveRegion(
  country?: string | null,
  token?: string | null,
): string {
  const clean = (country || '').toLowerCase().trim();
  if (clean && VALID_REGIONS.has(clean)) {
    return clean;
  }
  const fromJwt = extractRegionFromJwt(token);
  if (fromJwt) {
    return fromJwt;
  }
  return 'global';
}

export function resolveLoginRegion(options: {
  responseRegion?: string | null;
  token?: string | null;
  activeRegion?: string | null;
  userCountry?: string | null;
}): string {
  const candidates = [
    options.responseRegion,
    extractRegionFromJwt(options.token),
    options.activeRegion,
    options.userCountry,
  ];
  for (const cand of candidates) {
    const clean = cand?.toLowerCase().trim();
    if (clean && VALID_REGIONS.has(clean) && clean !== 'global') {
      return clean;
    }
  }
  return 'global';
}

type LoginAttemptRequest = {
  country: string;
  username: string;
  password: string;
};

type GetGeneralRequest = {
  token: string;
  country: string;
  accountId: string;
};

export type CGMGraphResult = {
  connection: any;
  graphData: any[];
  activeSensors: any[];
  patientName: string;
};

export type CGMLiveResult = {
  connection: any;
  patientName: string;
};

export type PollStateKind = 'ok' | 'warmup' | 'signalLoss' | 'noSensor' | 'error';

/**
 * Phase-aligned smart polling delay calculator:
 * FreeStyle Libre sensors publish roughly every 60 seconds.
 * - Immediately after a fresh reading arrives (age < 55s), sleep until ~62s after
 *   the reading timestamp (zero wasted polls during the quiet window).
 * - Once a new reading is due (55s <= age < 180s), check every 10s to catch the
 *   fresh reading within seconds of Abbott LibreView receiving it.
 * - During longer gaps, warmup, or no-sensor states, poll every 20–25s.
 * - On HTTP 429/430 rate limits, apply exponential backoff (30s -> 60s -> 120s -> 180s).
 */
export function computeNextPollDelayMs(params: {
  stateKind: PollStateKind;
  lastReadingTsMs?: number | null;
  nowMs?: number;
  consecutiveRateLimits?: number;
  retryAfterSec?: number | null;
}): number {
  const rateHits = Math.max(0, Math.floor(params.consecutiveRateLimits ?? 0));
  if (rateHits > 0) {
    const expMs = Math.min(180_000, 30_000 * Math.pow(2, rateHits - 1));
    const retryMs =
      typeof params.retryAfterSec === 'number' &&
      Number.isFinite(params.retryAfterSec) &&
      params.retryAfterSec > 0
        ? Math.min(300_000, Math.round(params.retryAfterSec * 1000))
        : 0;
    return Math.max(expMs, retryMs);
  }

  const now = params.nowMs ?? Date.now();
  if (
    params.stateKind === 'ok' &&
    typeof params.lastReadingTsMs === 'number' &&
    Number.isFinite(params.lastReadingTsMs)
  ) {
    const ageMs = now - params.lastReadingTsMs;
    // Guard against minor future clock skew
    if (ageMs < -5_000) {
      return 30_000;
    }
    if (ageMs < 55_000) {
      return Math.max(6_000, Math.min(58_000, 62_000 - Math.max(0, ageMs)));
    }
    if (ageMs < 180_000) {
      return 10_000;
    }
    return 20_000;
  }

  if (params.stateKind === 'error') {
    return 20_000;
  }

  return 25_000;
}

interface CachedSessionMeta {
  cacheKey: string;
  baseURL: string;
  patientId: string;
  patientName: string;
}

let cachedSessionMeta: CachedSessionMeta | null = null;

function extractRateLimit(error: any): { error: 'RATE_LIMITED'; retryAfterSec: number; message: string } | null {
  const status = error?.response?.status;
  if (status !== 429 && status !== 430) return null;
  const rawRetry = error?.response?.headers?.['retry-after'];
  const parsed = Number(rawRetry);
  const retryAfterSec = Number.isFinite(parsed) && parsed > 0 ? Math.min(300, Math.ceil(parsed)) : 45;
  return {
    error: 'RATE_LIMITED',
    retryAfterSec,
    message: `LibreView rate limited (HTTP ${status}). Backing off ${retryAfterSec}s.`,
  };
}

export async function getAuthToken(request: LoginAttemptRequest): Promise<
  | {
      token: string;
      accountId: string;
      accountCountry: string;
    }
  | { error: number }
  | null
> {
  try {
    let activeRegion = (request.country || 'global').toLowerCase().trim();
    if (!VALID_REGIONS.has(activeRegion)) {
      activeRegion = 'global';
    }

    let response = await axios({
      method: 'post',
      baseURL: getBaseUrl(activeRegion),
      url: '/auth/login',
      data: {
        email: request.username,
        password: request.password,
      },
      headers: LLU_HEADERS,
    });

    if (response.data?.status !== 0) {
      return {
        error: response.data?.status || 999999,
      };
    }

    const resData = response.data?.data;
    const needsRedirect =
      Boolean(resData?.redirect && resData?.region) ||
      Boolean(!resData?.authTicket?.token && resData?.region);

    if (needsRedirect) {
      const redirectRegion = String(resData.region).toLowerCase().trim();
      if (!VALID_REGIONS.has(redirectRegion)) {
        return { error: 999999 };
      }
      activeRegion = redirectRegion;
      response = await axios({
        method: 'post',
        baseURL: getBaseUrl(activeRegion),
        url: '/auth/login',
        data: {
          email: request.username,
          password: request.password,
        },
        headers: LLU_HEADERS,
      });

      if (response.data?.status !== 0) {
        return {
          error: response.data?.status || 999999,
        };
      }
    }

    const token = response.data?.data?.authTicket?.token;
    const accountId = response.data?.data?.user?.id;
    if (!token || !accountId) {
      return {
        error: response.data?.status || 4,
      };
    }
    const finalRegion = resolveLoginRegion({
      responseRegion: response.data?.data?.region,
      token,
      activeRegion,
      userCountry: response.data?.data?.user?.country,
    });

    return {
      token,
      accountId,
      accountCountry: finalRegion,
    };
  } catch (error) {
    console.log('Unable to get the token: ', error);
    throw error;
  }
}

function checkLibreApiStatus(
  data: any,
  fallbackMsg: string,
): { error: 'TERMS_REQUIRED' | 'API_ERROR'; message: string } | null {
  if (!data || data.status === undefined || data.status === 0) return null;
  if (data.status === 4) {
    return {
      error: 'TERMS_REQUIRED',
      message:
        'LibreLinkUp terms updated (status=4). Open the official LibreLinkUp mobile app and accept the terms.',
    };
  }
  const detail =
    data?.error?.message || data?.message || `${fallbackMsg} (status=${data.status})`;
  return {
    error: 'API_ERROR',
    message: String(detail),
  };
}

async function fetchConnectionsWithRedirect(request: GetGeneralRequest): Promise<{
  connections: any[];
  baseURL: string;
  headers: Record<string, string>;
  apiError?: { error: 'TERMS_REQUIRED' | 'API_ERROR'; message: string };
}> {
  let region = resolveEffectiveRegion(request.country, request.token);
  if (region !== (request.country || '').toLowerCase()) {
    try {
      useAuthStore.getState().setCountry(region);
    } catch {
      // ignore if store unavailable outside renderer
    }
  }

  let baseURL = getBaseUrl(region);
  const headers = {
    ...LLU_HEADERS,
    Authorization: `Bearer ${request.token}`,
    'Account-Id': hash256(request.accountId),
  };

  let connResponse = await axios({
    method: 'get',
    baseURL,
    headers,
    url: '/connections',
  });

  const connData = connResponse.data?.data;
  if (
    connData &&
    !Array.isArray(connData) &&
    connData.redirect &&
    connData.region
  ) {
    const redirectRegion = String(connData.region).toLowerCase().trim();
    if (VALID_REGIONS.has(redirectRegion)) {
      region = redirectRegion;
      baseURL = getBaseUrl(region);
      try {
        useAuthStore.getState().setCountry(region);
      } catch {
        // ignore
      }
      connResponse = await axios({
        method: 'get',
        baseURL,
        headers,
        url: '/connections',
      });
    }
  }

  const apiError = checkLibreApiStatus(
    connResponse.data,
    'Unable to fetch LibreLinkUp connections',
  );
  if (apiError) {
    return { connections: [], baseURL, headers, apiError };
  }

  const list = Array.isArray(connResponse.data?.data)
    ? connResponse.data.data
    : [];
  return { connections: list, baseURL, headers };
}

export async function getCGMGraphData(
  request: GetGeneralRequest,
): Promise<
  | CGMGraphResult
  | null
  | { error: string; message: string; retryAfterSec?: number }
> {
  try {
    const cacheKey = `${request.token}:${request.accountId}`;
    const region = resolveEffectiveRegion(request.country, request.token);
    const headers = {
      ...LLU_HEADERS,
      Authorization: `Bearer ${request.token}`,
      'Account-Id': hash256(request.accountId),
    };

    let baseURL = getBaseUrl(region);
    let patientId: string | null = null;
    let fallbackPatientName = '';

    // Fast path: reuse cached patientId & regional host so /graph costs only 1 HTTP request
    if (cachedSessionMeta && cachedSessionMeta.cacheKey === cacheKey) {
      baseURL = cachedSessionMeta.baseURL;
      patientId = cachedSessionMeta.patientId;
      fallbackPatientName = cachedSessionMeta.patientName;
    } else {
      const connResult = await fetchConnectionsWithRedirect(request);
      if (connResult.apiError) {
        return connResult.apiError;
      }
      if (connResult.connections.length === 0) {
        cachedSessionMeta = null;
        return {
          error: 'NO_CONNECTIONS',
          message:
            'No LibreLinkUp connections found. Please set up a connection in your Libre app.',
        };
      }
      const firstConn = connResult.connections[0];
      patientId = firstConn?.patientId ?? null;
      baseURL = connResult.baseURL;
      fallbackPatientName = [firstConn?.firstName, firstConn?.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (patientId) {
        cachedSessionMeta = {
          cacheKey,
          baseURL,
          patientId,
          patientName: fallbackPatientName,
        };
      }
    }

    if (!patientId) {
      return null;
    }

    let graphResponse: any;
    try {
      graphResponse = await axios({
        method: 'get',
        baseURL,
        headers,
        url: `/connections/${patientId}/graph`,
        timeout: 10_000,
      });
    } catch (graphErr: any) {
      // If cached patientId/host went stale (404/403), refresh /connections once
      if (
        cachedSessionMeta &&
        (graphErr?.response?.status === 404 ||
          graphErr?.response?.status === 403)
      ) {
        cachedSessionMeta = null;
        const connResult = await fetchConnectionsWithRedirect(request);
        if (connResult.apiError) {
          return connResult.apiError;
        }
        if (connResult.connections.length === 0) {
          return {
            error: 'NO_CONNECTIONS',
            message:
              'No LibreLinkUp connections found. Please set up a connection in your Libre app.',
          };
        }
        const firstConn = connResult.connections[0];
        patientId = firstConn?.patientId ?? null;
        baseURL = connResult.baseURL;
        fallbackPatientName = [firstConn?.firstName, firstConn?.lastName]
          .filter(Boolean)
          .join(' ')
          .trim();
        if (!patientId) return null;
        cachedSessionMeta = {
          cacheKey,
          baseURL,
          patientId,
          patientName: fallbackPatientName,
        };
        graphResponse = await axios({
          method: 'get',
          baseURL,
          headers,
          url: `/connections/${patientId}/graph`,
          timeout: 10_000,
        });
      } else {
        throw graphErr;
      }
    }

    const graphApiErr = checkLibreApiStatus(
      graphResponse?.data,
      'Unable to fetch glucose graph data',
    );
    if (graphApiErr) {
      return graphApiErr;
    }

    const payload = graphResponse?.data?.data;
    const connection = payload?.connection;
    if (!connection) {
      return null;
    }

    const patientName =
      [connection?.firstName, connection?.lastName]
        .filter(Boolean)
        .join(' ')
        .trim() || fallbackPatientName;

    if (cachedSessionMeta && patientName) {
      cachedSessionMeta.patientName = patientName;
    }

    return {
      connection,
      graphData: Array.isArray(payload?.graphData) ? payload.graphData : [],
      activeSensors: Array.isArray(payload?.activeSensors)
        ? payload.activeSensors
        : [],
      patientName,
    };
  } catch (error: any) {
    const rateLimited = extractRateLimit(error);
    if (rateLimited) {
      return rateLimited;
    }
    console.log('Unable to getCGMGraphData: ', error);
    if (error?.response?.status === 401) {
      cachedSessionMeta = null;
      return {
        error: 'UNAUTHORIZED',
        message: 'Session expired. Please log in again.',
      };
    }
  }

  return null;
}

/**
 * Lightweight 1-request (~1 KB) live glucose fetch via /connections.
 * Avoids downloading 12h /graph payload on every 1-minute sensor heartbeat.
 */
export async function getCGMLiveReading(
  request: GetGeneralRequest,
): Promise<
  | CGMLiveResult
  | null
  | { error: string; message: string; retryAfterSec?: number }
> {
  try {
    const { connections, baseURL, apiError } = await fetchConnectionsWithRedirect(request);
    if (apiError) {
      return apiError;
    }
    if (connections.length === 0) {
      cachedSessionMeta = null;
      return {
        error: 'NO_CONNECTIONS',
        message:
          'No LibreLinkUp connections found. Please set up a connection in your Libre app.',
      };
    }
    const firstConn =
      connections.find((c: any) => Boolean(c?.glucoseMeasurement)) ||
      connections[0];
    const patientName = [firstConn?.firstName, firstConn?.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (firstConn?.patientId) {
      cachedSessionMeta = {
        cacheKey: `${request.token}:${request.accountId}`,
        baseURL,
        patientId: firstConn.patientId,
        patientName,
      };
    }

    return {
      connection: firstConn,
      patientName,
    };
  } catch (error: any) {
    const rateLimited = extractRateLimit(error);
    if (rateLimited) {
      return rateLimited;
    }
    console.log('Unable to getCGMLiveReading: ', error);
    if (error?.response?.status === 401) {
      cachedSessionMeta = null;
      return {
        error: 'UNAUTHORIZED',
        message: 'Session expired. Please log in again.',
      };
    }
  }
  return null;
}

export async function getCGMData(
  request: GetGeneralRequest,
): Promise<any | null | { error: string; message: string }> {
  const res = await getCGMGraphData(request);
  if (!res) return null;
  if ('error' in res) return res;
  return res.connection;
}

export async function getConnection(
  request: GetGeneralRequest,
): Promise<any | null | { error: string }> {
  try {
    const { connections } = await fetchConnectionsWithRedirect(request);
    return connections[0] ?? null;
  } catch (error: any) {
    console.log('Unable to getConnection: ', error);
    if (error?.response?.status === 401) {
      return { error: 'UNAUTHORIZED' };
    }
  }

  return null;
}
