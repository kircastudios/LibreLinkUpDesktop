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

async function fetchConnectionsWithRedirect(request: GetGeneralRequest): Promise<{
  connections: any[];
  baseURL: string;
  headers: Record<string, string>;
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

  const list = Array.isArray(connResponse.data?.data)
    ? connResponse.data.data
    : [];
  return { connections: list, baseURL, headers };
}

export async function getCGMGraphData(
  request: GetGeneralRequest,
): Promise<CGMGraphResult | null | { error: string; message: string }> {
  try {
    const { connections, baseURL, headers } =
      await fetchConnectionsWithRedirect(request);

    if (connections.length === 0) {
      return {
        error: 'NO_CONNECTIONS',
        message:
          'No LibreLinkUp connections found. Please set up a connection in your Libre app.',
      };
    }

    const firstConn = connections[0];
    const patientId = firstConn?.patientId;
    if (!patientId) {
      return null;
    }

    const graphResponse = await axios({
      method: 'get',
      baseURL,
      headers,
      url: `/connections/${patientId}/graph`,
    });

    const payload = graphResponse?.data?.data;
    const connection = payload?.connection;
    if (!connection) {
      return null;
    }

    const patientName = [
      connection?.firstName ?? firstConn?.firstName,
      connection?.lastName ?? firstConn?.lastName,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    return {
      connection,
      graphData: Array.isArray(payload?.graphData) ? payload.graphData : [],
      activeSensors: Array.isArray(payload?.activeSensors)
        ? payload.activeSensors
        : [],
      patientName,
    };
  } catch (error: any) {
    console.log('Unable to getCGMGraphData: ', error);
    if (error?.response?.status === 401) {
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
