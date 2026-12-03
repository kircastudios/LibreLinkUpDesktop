import { ipcMain, shell } from 'electron';
import fs from 'fs';
import path from 'path';

const CF_API_BASE = 'https://api.cloudflare.com/client/v4';
const DEFAULT_SCRIPT_NAME = 'librelinkup-cloud-tracker';
const D1_DB_NAME = 'libre-tracker-db';

const VALID_LIBRE_REGIONS = new Set([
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

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS readings (
    timestamp_ms INTEGER PRIMARY KEY,
    value_mg_dl INTEGER NOT NULL,
    trend_arrow INTEGER,
    factory_ts TEXT,
    local_ts TEXT,
    patient_id TEXT,
    created_at INTEGER NOT NULL
  );`,
  `DROP INDEX IF EXISTS idx_readings_ts;`,
  `CREATE TABLE IF NOT EXISTS auth_cache (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    token TEXT NOT NULL,
    account_id TEXT NOT NULL,
    region TEXT NOT NULL,
    patient_id TEXT,
    patient_name TEXT,
    expires_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    urgent_low INTEGER NOT NULL DEFAULT 54,
    target_low INTEGER NOT NULL DEFAULT 70,
    target_high INTEGER NOT NULL DEFAULT 180,
    urgent_high INTEGER NOT NULL DEFAULT 250,
    patient_name TEXT
  );`,
  `INSERT OR IGNORE INTO settings (id, urgent_low, target_low, target_high, urgent_high)
   VALUES (1, 54, 70, 180, 250);`,
  `CREATE TABLE IF NOT EXISTS user_prefs (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    lang TEXT,
    unit TEXT,
    timezone TEXT
  );`,
  `CREATE TABLE IF NOT EXISTS sync_status (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_ok_ms INTEGER,
    last_err_ms INTEGER,
    last_error TEXT
  );`,
];

export type CloudDeployStepId =
  | 'subdomain'
  | 'd1'
  | 'schema'
  | 'worker'
  | 'triggers'
  | 'verify';

export interface CloudDeployPayload {
  apiToken: string;
  accountId: string;
  subdomain?: string;
  scriptName?: string;
  libreEmail: string;
  librePassword: string;
  libreRegion?: string;
  reportSecret: string;
  patientName?: string;
  lang?: string;
  unit?: string;
  timeZone?: string;
  thresholds?: {
    urgentLow: number;
    targetLow: number;
    targetHigh: number;
    urgentHigh: number;
  };
}

function sanitizeLine(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n]/g, '').trim();
}

function loadBundledWorkerSource(): string {
  const candidates = [
    path.join(__dirname, 'cloud-worker.mjs'),
    path.join(__dirname, '../../release/app/dist/main/cloud-worker.mjs'),
    path.join(__dirname, '../../.erb/dll/cloud-worker.mjs'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const content = fs.readFileSync(p, 'utf8');
      if (content.length > 100) return content;
    }
  }
  throw new Error(
    'Bundled cloud-worker.mjs was not found. Please rebuild the application.',
  );
}

async function cfRequest<T = any>(
  apiToken: string,
  endpoint: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; result: T | null; errors: string[] }> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${apiToken}`);
  if (
    init.body &&
    typeof init.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${CF_API_BASE}${endpoint}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(25000),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  const errors: string[] = Array.isArray(data?.errors)
    ? data.errors
        .map((e: any) =>
          e?.code ? `[${e.code}] ${e.message || ''}` : String(e?.message || e),
        )
        .filter(Boolean)
    : [];

  if (!res.ok || data?.success === false) {
    return {
      ok: false,
      status: res.status,
      result: (data?.result as T) ?? null,
      errors: errors.length > 0 ? errors : [`HTTP ${res.status}`],
    };
  }

  return {
    ok: true,
    status: res.status,
    result: (data?.result as T) ?? null,
    errors: [],
  };
}

function formatCfErrors(errors: string[]): string {
  const msg = errors.join('; ');
  if (/401|403|Authentication|Authorization|permission/i.test(msg)) {
    return `${msg} — Ensure your API Token has Account Settings: Read, Workers Scripts: Edit, and D1: Edit.`;
  }
  return msg;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const registerCloudflareHandlers = () => {
  ipcMain.handle('open-external-url', async (_event, rawUrl: unknown) => {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!/^https:\/\/[^\s]+$/i.test(trimmed)) return false;
    try {
      await shell.openExternal(trimmed);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(
    'cloudflare-verify-token',
    async (_event, payload: { apiToken?: string }) => {
      const apiToken = sanitizeLine(payload?.apiToken);
      if (!apiToken || /\s/.test(apiToken)) {
        return {
          ok: false,
          error: 'Please enter a valid Cloudflare API Token.',
        };
      }

      try {
        const accRes = await cfRequest<Array<{ id: string; name: string }>>(
          apiToken,
          '/accounts?per_page=50',
        );
        if (
          !accRes.ok ||
          !Array.isArray(accRes.result) ||
          accRes.result.length === 0
        ) {
          return {
            ok: false,
            error:
              accRes.errors.length > 0
                ? formatCfErrors(accRes.errors)
                : 'No Cloudflare accounts found for this token. Make sure Account Settings: Read is enabled.',
          };
        }

        const accounts = await Promise.all(
          accRes.result.slice(0, 10).map(async (acc) => {
            const subRes = await cfRequest<{ subdomain?: string }>(
              apiToken,
              `/accounts/${acc.id}/workers/subdomain`,
            );
            return {
              id: acc.id,
              name: acc.name,
              subdomain:
                subRes.ok && subRes.result?.subdomain
                  ? String(subRes.result.subdomain)
                  : null,
            };
          }),
        );

        return { ok: true, accounts };
      } catch (err: any) {
        return {
          ok: false,
          error: err?.message || 'Unable to contact Cloudflare API.',
        };
      }
    },
  );

  ipcMain.handle(
    'cloudflare-deploy-worker',
    async (event, rawPayload: CloudDeployPayload) => {
      let currentStep: CloudDeployStepId = 'subdomain';

      const sendProgress = (
        stepId: CloudDeployStepId,
        status: 'running' | 'done' | 'error',
        detail?: string,
      ) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('cloudflare-deploy-progress', {
            stepId,
            status,
            detail,
          });
        }
      };

      const failStep = (stepId: CloudDeployStepId, message: string) => {
        sendProgress(stepId, 'error', message);
        return { ok: false, stepId, error: message };
      };

      try {
        const apiToken = sanitizeLine(rawPayload?.apiToken);
        const accountId = sanitizeLine(rawPayload?.accountId);
        const requestedSubdomain = sanitizeLine(rawPayload?.subdomain).toLowerCase();
        const scriptName = (
          sanitizeLine(rawPayload?.scriptName) || DEFAULT_SCRIPT_NAME
        ).toLowerCase();
        const libreEmail = sanitizeLine(rawPayload?.libreEmail);
        const librePassword =
          typeof rawPayload?.librePassword === 'string'
            ? rawPayload.librePassword.replace(/[\r\n]/g, '')
            : '';
        const libreRegion = (
          sanitizeLine(rawPayload?.libreRegion) || 'global'
        ).toLowerCase();
        const reportSecret = sanitizeLine(rawPayload?.reportSecret);

        if (!apiToken || /\s/.test(apiToken)) {
          return failStep('subdomain', 'Invalid Cloudflare API Token.');
        }
        if (!/^[a-f0-9]{16,64}$/i.test(accountId)) {
          return failStep('subdomain', 'Invalid Cloudflare Account ID.');
        }
        if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(scriptName)) {
          return failStep(
            'subdomain',
            'Worker script name may only contain lowercase letters, numbers, and hyphens.',
          );
        }
        if (!libreEmail || !librePassword) {
          return failStep(
            'subdomain',
            'LibreLinkUp email and password are required.',
          );
        }
        if (!reportSecret || reportSecret.length < 8) {
          return failStep(
            'subdomain',
            'Access key (REPORT_SECRET) must be at least 8 characters.',
          );
        }
        const safeRegion = VALID_LIBRE_REGIONS.has(libreRegion)
          ? libreRegion
          : 'global';

        // Step 1: Resolve or register workers.dev subdomain
        currentStep = 'subdomain';
        sendProgress('subdomain', 'running');
        const subCheck = await cfRequest<{ subdomain?: string }>(
          apiToken,
          `/accounts/${accountId}/workers/subdomain`,
        );

        let activeSubdomain = subCheck.ok ? subCheck.result?.subdomain || '' : '';
        if (!activeSubdomain) {
          if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(requestedSubdomain)) {
            return failStep(
              'subdomain',
              'Please choose a valid workers.dev subdomain (lowercase letters, digits, hyphens).',
            );
          }
          const subPut = await cfRequest<{ subdomain?: string }>(
            apiToken,
            `/accounts/${accountId}/workers/subdomain`,
            {
              method: 'PUT',
              body: JSON.stringify({ subdomain: requestedSubdomain }),
            },
          );
          if (!subPut.ok) {
            return failStep('subdomain', formatCfErrors(subPut.errors));
          }
          activeSubdomain = subPut.result?.subdomain || requestedSubdomain;
        }
        sendProgress('subdomain', 'done', `${activeSubdomain}.workers.dev`);

        // Step 2: Find or create D1 database
        currentStep = 'd1';
        sendProgress('d1', 'running');
        const listDb = await cfRequest<Array<{ uuid: string; name: string }>>(
          apiToken,
          `/accounts/${accountId}/d1/database?name=${encodeURIComponent(D1_DB_NAME)}`,
        );
        if (!listDb.ok) {
          return failStep('d1', formatCfErrors(listDb.errors));
        }

        const existingDb = Array.isArray(listDb.result)
          ? listDb.result.find((d) => d.name === D1_DB_NAME)
          : undefined;

        let databaseId = existingDb?.uuid || '';
        if (!databaseId) {
          const createDb = await cfRequest<{ uuid: string; name: string }>(
            apiToken,
            `/accounts/${accountId}/d1/database`,
            {
              method: 'POST',
              body: JSON.stringify({ name: D1_DB_NAME }),
            },
          );
          if (!createDb.ok || !createDb.result?.uuid) {
            return failStep('d1', formatCfErrors(createDb.errors));
          }
          databaseId = createDb.result.uuid;
        }
        sendProgress('d1', 'done', D1_DB_NAME);

        // Step 3: Initialize D1 schema idempotently
        currentStep = 'schema';
        sendProgress('schema', 'running');
        for (const sql of SCHEMA_STATEMENTS) {
          const qRes = await cfRequest(
            apiToken,
            `/accounts/${accountId}/d1/database/${databaseId}/query`,
            {
              method: 'POST',
              body: JSON.stringify({ sql }),
            },
          );
          if (!qRes.ok) {
            return failStep('schema', formatCfErrors(qRes.errors));
          }
        }
        sendProgress('schema', 'done');

        // Step 4: Upload Worker script + D1 binding + secrets
        currentStep = 'worker';
        sendProgress('worker', 'running');
        const workerSource = loadBundledWorkerSource();

        const metadata = {
          main_module: 'worker.mjs',
          compatibility_date: '2025-04-01',
          bindings: [
            { type: 'd1', name: 'DB', id: databaseId },
            { type: 'secret_text', name: 'LIBRE_EMAIL', text: libreEmail },
            {
              type: 'secret_text',
              name: 'LIBRE_PASSWORD',
              text: librePassword,
            },
            { type: 'secret_text', name: 'LIBRE_REGION', text: safeRegion },
            { type: 'secret_text', name: 'REPORT_SECRET', text: reportSecret },
          ],
        };

        const formData = new FormData();
        formData.append(
          'metadata',
          new Blob([JSON.stringify(metadata)], { type: 'application/json' }),
        );
        formData.append(
          'worker.mjs',
          new Blob([workerSource], { type: 'application/javascript+module' }),
          'worker.mjs',
        );

        const uploadRes = await cfRequest(
          apiToken,
          `/accounts/${accountId}/workers/scripts/${encodeURIComponent(scriptName)}`,
          {
            method: 'PUT',
            body: formData,
          },
        );
        if (!uploadRes.ok) {
          return failStep('worker', formatCfErrors(uploadRes.errors));
        }
        sendProgress('worker', 'done', scriptName);

        // Step 5: Enable workers.dev subdomain route & 5-minute cron schedule
        currentStep = 'triggers';
        sendProgress('triggers', 'running');
        let enableSub = await cfRequest(
          apiToken,
          `/accounts/${accountId}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
          {
            method: 'POST',
            body: JSON.stringify({ enabled: true }),
          },
        );
        if (!enableSub.ok && enableSub.status === 405) {
          enableSub = await cfRequest(
            apiToken,
            `/accounts/${accountId}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
            {
              method: 'PUT',
              body: JSON.stringify({ enabled: true }),
            },
          );
        }
        if (!enableSub.ok) {
          return failStep('triggers', formatCfErrors(enableSub.errors));
        }

        const cronRes = await cfRequest(
          apiToken,
          `/accounts/${accountId}/workers/scripts/${encodeURIComponent(scriptName)}/schedules`,
          {
            method: 'PUT',
            body: JSON.stringify([{ cron: '*/5 * * * *' }]),
          },
        );
        if (!cronRes.ok) {
          return failStep('triggers', formatCfErrors(cronRes.errors));
        }
        sendProgress('triggers', 'done', '*/5 * * * *');

        // Step 6: Verify live Worker health, push preferences & trigger initial sync
        currentStep = 'verify';
        sendProgress('verify', 'running');
        const workerUrl = `https://${scriptName}.${activeSubdomain}.workers.dev`;

        let healthy = false;
        let lastHealthError = '';
        await sleep(1500);
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            const hRes = await fetch(`${workerUrl}/api/health`, {
              signal: AbortSignal.timeout(10000),
            });
            if (hRes.ok) {
              healthy = true;
              break;
            }
            lastHealthError = `HTTP ${hRes.status}`;
          } catch (e: any) {
            lastHealthError = e?.message || 'Network error';
          }
          await sleep(2000);
        }

        if (!healthy) {
          return failStep(
            'verify',
            `Worker deployed at ${workerUrl}, but health check did not respond yet (${lastHealthError}). Wait a few seconds and test the URL manually.`,
          );
        }

        // Push initial clinical preferences if provided
        if (rawPayload.thresholds || rawPayload.lang || rawPayload.unit || rawPayload.timeZone) {
          try {
            const settingsBody: Record<string, unknown> = {};
            if (rawPayload.thresholds) {
              settingsBody.urgentLow = rawPayload.thresholds.urgentLow;
              settingsBody.targetLow = rawPayload.thresholds.targetLow;
              settingsBody.targetHigh = rawPayload.thresholds.targetHigh;
              settingsBody.urgentHigh = rawPayload.thresholds.urgentHigh;
            }
            if (rawPayload.patientName) {
              settingsBody.patientName = sanitizeLine(rawPayload.patientName);
            }
            if (rawPayload.lang) settingsBody.lang = rawPayload.lang;
            if (rawPayload.unit) settingsBody.unit = rawPayload.unit;
            if (rawPayload.timeZone) settingsBody.timeZone = rawPayload.timeZone;

            await fetch(`${workerUrl}/api/settings`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${reportSecret}`,
              },
              body: JSON.stringify(settingsBody),
              signal: AbortSignal.timeout(10000),
            });
          } catch {
            // Non-fatal: user can adjust in UI later
          }
        }

        // Trigger initial LibreLinkUp sync so readings appear right away
        let syncedCount = 0;
        let syncWarning: string | null = null;
        try {
          const syncRes = await fetch(`${workerUrl}/api/sync`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${reportSecret}`,
            },
            signal: AbortSignal.timeout(20000),
          });
          const syncJson: any = await syncRes.json().catch(() => null);
          if (syncRes.ok && syncJson?.ok) {
            syncedCount = Number(syncJson.totalSaved ?? syncJson.saved ?? 0) || 0;
          } else {
            syncWarning =
              syncJson?.error || `Initial Libre sync returned HTTP ${syncRes.status}`;
          }
        } catch (syncErr: any) {
          syncWarning = syncErr?.message || 'Initial Libre sync timed out.';
        }

        sendProgress('verify', 'done', workerUrl);

        return {
          ok: true,
          workerUrl,
          subdomain: activeSubdomain,
          databaseId,
          syncedCount,
          syncWarning,
        };
      } catch (err: any) {
        return failStep(currentStep, err?.message || 'Unexpected deployment error.');
      }
    },
  );
};

export const destroyCloudflareHandlers = () => {
  ipcMain.removeHandler('open-external-url');
  ipcMain.removeHandler('cloudflare-verify-token');
  ipcMain.removeHandler('cloudflare-deploy-worker');
};
