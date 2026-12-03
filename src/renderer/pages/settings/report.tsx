import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SettingsLayout from '@/layouts/settings-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuthStore } from '@/stores/auth';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';
import { useReportStore } from '@/stores/reportStore';
import { getCGMGraphData } from '@/lib/linkup';
import {
  extractReadingsFromGraphResponse,
  GlucoseReading,
  mergeReadings,
} from '@/lib/history';
import {
  detectSystemTimeZone,
  formatGlucose,
  formatZonedDateTime,
  generateDoctorReportHtml,
  getTrendMeta,
  normalizeUnit,
} from '@/lib/reportGenerator';
import {
  getReportStrings,
  SUPPORTED_REPORT_LANGS,
} from '@/lib/reportI18n';
import {
  generateDoctorPdf,
  loadGlucoseReadings,
  openExternalUrl,
  parseCloudWorkerUrl,
  saveGlucoseReadings,
} from '@/lib/utils';
import {
  CheckCircledIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
} from '@radix-ui/react-icons';
import { toast } from 'sonner';

function localDateInputToRange(fromStr: string, toStr: string) {
  const fromParts = fromStr.split('-').map(Number);
  const toParts = toStr.split('-').map(Number);
  let fromMs = new Date(
    fromParts[0],
    (fromParts[1] || 1) - 1,
    fromParts[2] || 1,
    0,
    0,
    0,
    0,
  ).getTime();
  let toMs = new Date(
    toParts[0],
    (toParts[1] || 1) - 1,
    toParts[2] || 1,
    23,
    59,
    59,
    999,
  ).getTime();
  if (fromMs > toMs) {
    const tmpStart = new Date(
      toParts[0],
      (toParts[1] || 1) - 1,
      toParts[2] || 1,
      0,
      0,
      0,
      0,
    ).getTime();
    const tmpEnd = new Date(
      fromParts[0],
      (fromParts[1] || 1) - 1,
      fromParts[2] || 1,
      23,
      59,
      59,
      999,
    ).getTime();
    fromMs = tmpStart;
    toMs = tmpEnd;
  }
  const days = Math.max(1, Math.round((toMs - fromMs) / 86400_000));
  return { fromMs, toMs, days };
}

function toLocalInputDate(tsMs: number): string {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function SettingsReportPage() {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const token = useAuthStore((state) => state.token);
  const country = useAuthStore((state) => state.country);
  const accountId = useAuthStore((state) => state.accountId);
  const authLang = useAuthStore((state) => state.language);
  const resultUnit = useAuthStore((state) => state.resultUnit);
  const alertStore = useAlertStore();

  const {
    patientName,
    cloudWorkerUrl,
    cloudApiSecret,
    setPatientName,
    setCloudWorkerUrl,
    setCloudApiSecret,
  } = useReportStore();

  const [readings, setReadings] = useState<GlucoseReading[]>([]);
  const [presetDays, setPresetDays] = useState<string>('14');
  const [customFrom, setCustomFrom] = useState<string>(
    toLocalInputDate(Date.now() - 14 * 86400_000),
  );
  const [customTo, setCustomTo] = useState<string>(
    toLocalInputDate(Date.now()),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const effective = getEffectiveThresholds(alertStore);
  const systemTz = detectSystemTimeZone();
  const selectedAppLang = authLang || i18n.language || 'en';
  const reportStrings = getReportStrings(selectedAppLang);
  const reportLangLabel =
    SUPPORTED_REPORT_LANGS.find((l) => l.code === reportStrings.langCode)
      ?.label || reportStrings.langCode.toUpperCase();

  const isCloudConnected = Boolean(cloudWorkerUrl.trim());
  const parsedCloud = parseCloudWorkerUrl(cloudWorkerUrl);
  const effectiveSecret =
    cloudApiSecret.trim() || parsedCloud?.embeddedKey || '';
  const liveReportUrl = parsedCloud
    ? `${parsedCloud.origin}/?lang=${reportStrings.langCode}${
        effectiveSecret ? `&key=${encodeURIComponent(effectiveSecret)}` : ''
      }`
    : '';

  const refreshLocalHistory = async () => {
    const res = await loadGlucoseReadings();
    setReadings(Array.isArray(res?.readings) ? res.readings : []);
  };

  useEffect(() => {
    refreshLocalHistory();

    if (token && accountId) {
      getCGMGraphData({
        token,
        country: country ?? 'global',
        accountId,
      })
        .then(async (res) => {
          if (res && !('error' in res)) {
            if (res.patientName && !patientName) {
              setPatientName(res.patientName);
            }
            const fresh = extractReadingsFromGraphResponse(
              res.connection,
              res.graphData,
            );
            if (fresh.length > 0) {
              await saveGlucoseReadings(fresh);
              await refreshLocalHistory();
            }
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleSyncLatestCloud = async () => {
    const parsedWorker = parseCloudWorkerUrl(cloudWorkerUrl);
    if (!parsedWorker) {
      toast.error(t('CloudUrlHttpsError'));
      return;
    }

    const baseUrl = parsedWorker.origin;
    let secret = cloudApiSecret.trim();
    if (!secret && parsedWorker.embeddedKey) {
      secret = parsedWorker.embeddedKey;
      setCloudApiSecret(secret);
    }
    if (cloudWorkerUrl.trim() !== baseUrl) {
      setCloudWorkerUrl(baseUrl);
    }

    setIsSyncing(true);
    try {
      const headers: Record<string, string> = {};
      if (secret) headers.Authorization = `Bearer ${secret}`;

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
      const merged = mergeReadings(localRes?.readings || [], cloudReadings);
      setReadings(merged);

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

  const handleGeneratePdf = async () => {
    setIsGenerating(true);
    try {
      let currentReadings = readings;

      if (token && accountId) {
        try {
          const res = await getCGMGraphData({
            token,
            country: country ?? 'global',
            accountId,
          });
          if (res && !('error' in res)) {
            const fresh = extractReadingsFromGraphResponse(
              res.connection,
              res.graphData,
            );
            if (fresh.length > 0) {
              await saveGlucoseReadings(fresh);
              currentReadings = mergeReadings(currentReadings, fresh);
              setReadings(currentReadings);
            }
          }
        } catch {
          // continue with existing readings
        }
      }

      let fromMs: number;
      let toMs: number;
      let days: number;

      if (presetDays === 'custom') {
        const isoDateRx = /^\d{4}-\d{2}-\d{2}$/;
        if (!isoDateRx.test(customFrom) || !isoDateRx.test(customTo)) {
          toast.error(t('ThresholdInvalidNumbers'));
          return;
        }
        const range = localDateInputToRange(customFrom, customTo);
        if (!Number.isFinite(range.fromMs) || !Number.isFinite(range.toMs)) {
          toast.error(t('ThresholdInvalidNumbers'));
          return;
        }
        fromMs = range.fromMs;
        toMs = range.toMs;
        days = range.days;
      } else {
        days = Number(presetDays) || 14;
        toMs = Date.now();
        fromMs = toMs - days * 86400_000;
      }

      const latest =
        currentReadings.length > 0
          ? currentReadings[currentReadings.length - 1]
          : null;
      const latestTrend = latest
        ? getTrendMeta(latest.trendArrow, reportStrings.langCode)
        : null;

      const html = generateDoctorReportHtml({
        patientName: patientName.trim() || t('DefaultPatientName'),
        readings: currentReadings,
        thresholds: {
          urgentLow: effective.urgentLow,
          targetLow: effective.low,
          targetHigh: effective.high,
          urgentHigh: effective.urgentHigh,
        },
        days,
        fromMs,
        toMs,
        lang: reportStrings.langCode,
        unit: normalizeUnit(resultUnit),
        timeZone: systemTz,
        localOnlyWarning: !isCloudConnected,
        liveSnapshot:
          latest && latestTrend
            ? {
                valueMgDl: latest.valueMgDl,
                trendArrow: latestTrend.arrow,
                trendSymbol: latestTrend.symbol,
                trendLabel: latestTrend.label,
                timestampMs: latest.timestampMs,
              }
            : null,
      });

      const dateTag = toLocalInputDate(Date.now());
      const defaultFileName = `CGM_Doctor_Report_${reportStrings.langCode.toUpperCase()}_${dateTag}.pdf`;
      const result = await generateDoctorPdf(
        html,
        defaultFileName,
        t('PdfSaveDialogTitle'),
        t('PdfFilterName'),
      );

      if (result?.canceled) {
        return;
      }
      if (result?.error) {
        toast.error(t('PdfFailedToast', { message: result.error }));
        return;
      }
      toast.success(t('PdfSavedToast'));
    } catch (err: any) {
      toast.error(
        t('PdfFailedToast', { message: err?.message || 'Unknown error' }),
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const oldestMs = readings.length > 0 ? readings[0].timestampMs : null;
  const newestMs =
    readings.length > 0 ? readings[readings.length - 1].timestampMs : null;

  return (
    <SettingsLayout>
      <div className="space-y-5 pb-8">
        <div>
          <h2 className="text-lg font-semibold">{t('DoctorReportPageTitle')}</h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t('ActiveTargetSummary', {
              low: effective.low,
              high: effective.high,
              uLow: effective.urgentLow,
              uHigh: effective.urgentHigh,
            })}
            {normalizeUnit(resultUnit) === 'mmol/L'
              ? ` (${formatGlucose(effective.low, 'mmol/L')}–${formatGlucose(effective.high, 'mmol/L')} mmol/L)`
              : ''}
          </p>
        </div>

        {!isCloudConnected ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{t('LocalOnlyWarningTitle')}</p>
                <p className="opacity-90">{t('LocalOnlyWarningDesc')}</p>
              </div>
            </div>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate('/settings/cloud')}
              >
                {t('OpenCloudWizardBtn')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-medium">
              <CheckCircledIcon className="h-4 w-4 shrink-0" />
              <span>{t('CloudConnectedBarText')}</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSyncLatestCloud}
                disabled={isSyncing}
              >
                {isSyncing ? t('SyncingBtn') : t('SyncLatestFromCloudBtn')}
              </Button>
              {liveReportUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => openExternalUrl(liveReportUrl)}
                >
                  {t('OpenLiveCloudReportBtn')}
                  <ExternalLinkIcon className="ms-1.5 h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="rounded-lg border border-border p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t('ReportSettingsTitle')}</h3>
            <span className="text-[11px] rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
              {t('ReportLanguageBadge', { lang: reportLangLabel })}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-foreground/60 text-xs mb-1">
                {t('PatientNameLabel')}
              </p>
              <Input
                placeholder={t('PatientNamePlaceholder')}
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
              />
            </div>

            <div>
              <p className="text-foreground/60 text-xs mb-1">
                {t('ReportPeriodLabel')}
              </p>
              <Select value={presetDays} onValueChange={setPresetDays}>
                <SelectTrigger>
                  <SelectValue placeholder={t('SelectPeriodPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">{t('Last7Days')}</SelectItem>
                  <SelectItem value="14">{t('Last14Days')}</SelectItem>
                  <SelectItem value="30">{t('Last30Days')}</SelectItem>
                  <SelectItem value="90">{t('Last90Days')}</SelectItem>
                  <SelectItem value="custom">{t('CustomDateRange')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {presetDays === 'custom' && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-foreground/60 text-xs mb-1">
                  {t('StartDateLabel')}
                </p>
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </div>
              <div>
                <p className="text-foreground/60 text-xs mb-1">
                  {t('EndDateLabel')}
                </p>
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="rounded bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
            <div>
              {t('SavedReadingsCount')}{' '}
              <strong>
                {readings.length} {t('ReadingsUnit')}
              </strong>
            </div>
            {oldestMs && newestMs ? (
              <div>
                {t('RecordedRangeLabel')}{' '}
                {formatZonedDateTime(oldestMs, systemTz, reportStrings.bcp47)} —{' '}
                {formatZonedDateTime(newestMs, systemTz, reportStrings.bcp47)} (
                {Math.max(1, Math.ceil((newestMs - oldestMs) / 86400_000))}{' '}
                {t('DaysUnit')})
              </div>
            ) : (
              <div>{t('NoLocalReadingsYet')}</div>
            )}
          </div>

          <Button
            onClick={handleGeneratePdf}
            disabled={isGenerating}
            className="w-full"
          >
            {isGenerating ? t('GeneratingPdf') : t('GenerateDoctorPdfBtn')}
          </Button>
        </div>
      </div>
    </SettingsLayout>
  );
}
