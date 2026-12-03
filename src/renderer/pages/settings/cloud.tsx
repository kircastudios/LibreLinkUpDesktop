import React, { useState } from 'react';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import SettingsLayout from '@/layouts/settings-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CloudflareWizard } from '@/components/cloudflare-wizard';
import { useAuthStore } from '@/stores/auth';
import { useReportStore } from '@/stores/reportStore';
import { detectSystemTimeZone, normalizeUnit } from '@/lib/reportGenerator';
import { getReportStrings } from '@/lib/reportI18n';
import { GlucoseReading, mergeReadings } from '@/lib/history';
import {
  loadGlucoseReadings,
  openExternalUrl,
  parseCloudWorkerUrl,
  saveGlucoseReadings,
} from '@/lib/utils';
import {
  CheckCircledIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  MagicWandIcon,
} from '@radix-ui/react-icons';
import { toast } from 'sonner';

export default function SettingsCloudPage() {
  const { t, i18n } = useTranslation();
  const authLang = useAuthStore((s) => s.language);
  const resultUnit = useAuthStore((s) => s.resultUnit);
  const {
    cloudWorkerUrl,
    cloudApiSecret,
    patientName,
    setCloudWorkerUrl,
    setCloudApiSecret,
    setPatientName,
  } = useReportStore();

  const isConnected = Boolean(cloudWorkerUrl.trim());
  const [mode, setMode] = useState<'wizard' | 'manual'>(
    isConnected ? 'manual' : 'wizard',
  );
  const [isSyncing, setIsSyncing] = useState(false);

  const reportStrings = getReportStrings(authLang || i18n.language || 'en');
  const parsedCurrent = parseCloudWorkerUrl(cloudWorkerUrl);
  const effectiveSecret =
    cloudApiSecret.trim() || parsedCurrent?.embeddedKey || '';
  const liveReportUrl = parsedCurrent
    ? `${parsedCurrent.origin}/?lang=${reportStrings.langCode}${
        effectiveSecret ? `&key=${encodeURIComponent(effectiveSecret)}` : ''
      }`
    : '';

  const handleSyncCloud = async () => {
    const rawUrl = cloudWorkerUrl.trim();
    if (!rawUrl) {
      toast.error(t('CloudUrlMissingError'));
      return;
    }
    const parsedWorker = parseCloudWorkerUrl(rawUrl);
    if (!parsedWorker) {
      toast.error(t('CloudUrlHttpsError'));
      return;
    }

    const baseUrl = parsedWorker.origin;
    let secretToUse = cloudApiSecret.trim();
    if (!secretToUse && parsedWorker.embeddedKey) {
      secretToUse = parsedWorker.embeddedKey;
      setCloudApiSecret(secretToUse);
    }
    if (rawUrl !== baseUrl) {
      setCloudWorkerUrl(baseUrl);
    }

    setIsSyncing(true);
    try {
      const headers: Record<string, string> = {};
      if (secretToUse) {
        headers.Authorization = `Bearer ${secretToUse}`;
      }

      // Keep Cloud Report language/unit aligned without altering user's custom thresholds
      if (secretToUse) {
        await axios
          .post(
            `${baseUrl}/api/settings`,
            {
              lang: reportStrings.langCode,
              unit: normalizeUnit(resultUnit),
              timeZone: detectSystemTimeZone(),
            },
            { headers, timeout: 8000 },
          )
          .catch(() => {});
      }

      const resp = await axios.get(`${baseUrl}/api/readings?days=90`, {
        headers,
        timeout: 15000,
      });

      const cloudReadings: GlucoseReading[] = Array.isArray(
        resp.data?.readings,
      )
        ? resp.data.readings
        : [];

      if (resp.data?.patientName && !patientName) {
        setPatientName(String(resp.data.patientName));
      }

      if (cloudReadings.length > 0) {
        await saveGlucoseReadings(cloudReadings);
      }

      const localRes = await loadGlucoseReadings();
      const merged = mergeReadings(
        localRes?.readings || [],
        cloudReadings,
      );

      toast.success(
        t('CloudSyncSuccess', {
          cloudCount: cloudReadings.length,
          totalCount: merged.length,
        }),
      );
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401) {
        toast.error(t('CloudAuthError'));
      } else {
        toast.error(
          t('CloudSyncFailed', { message: err?.message || 'Unknown error' }),
        );
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnect = () => {
    setCloudWorkerUrl('');
    setCloudApiSecret('');
    setMode('wizard');
    toast.success(t('CloudDisconnectedToast'));
  };

  return (
    <SettingsLayout>
      <div className="space-y-5 pb-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{t('CloudPageTitle')}</h2>
            <p className="text-xs text-muted-foreground mt-1">
              {t('CloudTrackerDesc')}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium shrink-0 ${
              isConnected
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isConnected ? (
              <>
                <CheckCircledIcon className="h-3.5 w-3.5" />
                {t('CloudStatusConnected')}
              </>
            ) : (
              <>
                <ExclamationTriangleIcon className="h-3.5 w-3.5" />
                {t('CloudStatusDisconnected')}
              </>
            )}
          </span>
        </div>

        {!isConnected && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
            <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{t('LocalOnlyWarningTitle')}</p>
              <p className="mt-0.5 opacity-90">{t('LocalOnlyWarningDesc')}</p>
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <Button
            type="button"
            variant={mode === 'wizard' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setMode('wizard')}
          >
            <MagicWandIcon className="me-1.5 h-3.5 w-3.5" />
            {t('CloudWizardTabBtn')}
          </Button>
          <Button
            type="button"
            variant={mode === 'manual' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setMode('manual')}
          >
            {t('CloudManualTabBtn')}
          </Button>
        </div>

        {mode === 'wizard' ? (
          <CloudflareWizard
            onSuccess={() => {
              setMode('manual');
            }}
          />
        ) : (
          <div className="rounded-lg border border-border p-4 space-y-4">
            <div>
              <h3 className="text-sm font-semibold">{t('CloudTrackerTitle')}</h3>
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-foreground/60 text-xs mb-1">
                  {t('CloudWorkerUrlLabel')}
                </p>
                <Input
                  placeholder="https://librelinkup-cloud-tracker.your-subdomain.workers.dev"
                  value={cloudWorkerUrl}
                  onChange={(e) => setCloudWorkerUrl(e.target.value)}
                />
              </div>
              <div>
                <p className="text-foreground/60 text-xs mb-1">
                  {t('CloudApiSecretLabel')}
                </p>
                <Input
                  type="password"
                  placeholder={t('CloudApiSecretPlaceholder')}
                  value={cloudApiSecret}
                  onChange={(e) => setCloudApiSecret(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={handleSyncCloud} disabled={isSyncing}>
                {isSyncing ? t('SyncingBtn') : t('TestAndSyncCloudBtn')}
              </Button>
              {liveReportUrl && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => openExternalUrl(liveReportUrl)}
                >
                  {t('OpenLiveCloudReportBtn')}
                  <ExternalLinkIcon className="ms-1.5 h-3.5 w-3.5" />
                </Button>
              )}
              {isConnected && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:text-destructive ms-auto"
                  onClick={handleDisconnect}
                >
                  {t('CloudDisconnectBtn')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}
