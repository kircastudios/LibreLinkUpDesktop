import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BaseLayout } from '@/layouts/base-layout';
import { useAuthStore } from '@/stores/auth';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';
import { useReportStore } from '@/stores/reportStore';
import {
  computeNextPollDelayMs,
  getCGMGraphData,
  getCGMLiveReading,
  type PollStateKind,
} from '@/lib/linkup';
import {
  extractReadingsFromGraphResponse,
  parseLibreTimestamp,
} from '@/lib/history';
import {
  clampSignalLossMinutes,
  formatCompactDuration,
  resolveSensorDisplayState,
} from '@/lib/sensorStatus';
import { TrendArrow } from '@/components/ui/trend-arrow';
import {
  ClockIcon,
  DrawingPinFilledIcon,
  DrawingPinIcon,
  ExclamationTriangleIcon,
  FileTextIcon,
  GearIcon,
} from '@radix-ui/react-icons';
import { LoadingScreen } from '@/components/ui/loading';
import { toast } from 'sonner';
import {
  openNewWindow,
  openExternalUrl,
  parseCloudWorkerUrl,
  getUserValue,
  getUserUnit,
  getWindowMode,
  getAlwaysOnTop,
  setAlwaysOnTop,
  setWindowPresentation,
  updateTrayNumber,
  updateTrayStatus,
  getTrayVisibility,
  setTrayVisibility,
  saveGlucoseReadings,
} from '@/lib/utils';
import { useGlucoseAlerts } from '@/hooks/useGlucoseAlerts';
import { useClearSession } from '@/hooks/session';

interface DashboardSnapshot {
  connection: any | null;
  activeSensors: any[];
}

export default function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { clearSession } = useClearSession();
  const alertStore = useAlertStore();
  const cloudWorkerUrl = useReportStore((s) => s.cloudWorkerUrl);
  const cloudApiSecret = useReportStore((s) => s.cloudApiSecret);
  const authLanguage = useAuthStore((s) => s.language);

  const liveCloudReportUrl = useMemo(() => {
    const parsed = parseCloudWorkerUrl(cloudWorkerUrl);
    if (!parsed) return '';
    const secret = cloudApiSecret.trim() || parsed.embeddedKey || '';
    const langCode = (authLanguage || i18n.language || 'en')
      .toLowerCase()
      .split(/[-_]/)[0];
    return `${parsed.origin}/?lang=${encodeURIComponent(langCode)}${
      secret ? `&key=${encodeURIComponent(secret)}` : ''
    }`;
  }, [cloudWorkerUrl, cloudApiSecret, authLanguage, i18n.language]);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>({
    connection: null,
    activeSensors: [],
  });
  const [isReady, setIsReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [currentWindowMode, setCurrentWindowMode] = useState<
    'overlay' | 'overlayTransparent'
  >('overlay');
  const [isPinned, setIsPinned] = useState(true);

  const lastSavedKeyRef = useRef<string>('');
  const lastErrorShownRef = useRef<number>(0);
  const noSensorSinceRef = useRef<number | null>(null);
  const lastValidConnectionRef = useRef<any | null>(null);
  const lastValidReadingMsRef = useRef<number | null>(null);
  const lastGraphFetchMsRef = useRef<number>(0);
  const lastSensorsRef = useRef<any[]>([]);
  const consecutiveRateLimitsRef = useRef<number>(0);
  const lastPollStateKindRef = useRef<PollStateKind>('ok');

  const signalLossMin = clampSignalLossMinutes(alertStore.signalLossMinutes);
  const signalLossMs = signalLossMin * 60_000;

  const effective = getEffectiveThresholds(
    alertStore,
    snapshot.connection?.targetLow,
    snapshot.connection?.targetHigh,
  );

  const displayState = useMemo(
    () =>
      resolveSensorDisplayState({
        connection: snapshot.connection,
        activeSensors: snapshot.activeSensors,
        nowMs,
        signalLossMinutes: signalLossMin,
      }),
    [snapshot.connection, snapshot.activeSensors, nowMs, signalLossMin],
  );

  const showErrorThrottled = (msg: string) => {
    const now = Date.now();
    if (now - lastErrorShownRef.current > 5 * 60_000) {
      lastErrorShownRef.current = now;
      toast.error(msg);
    }
  };

  const populateGraphData = async (): Promise<number> => {
    try {
      const {
        token: curToken,
        country: curCountry,
        accountId: curAccountId,
      } = useAuthStore.getState();

      const nowBefore = Date.now();
      const needsFullGraph =
        lastGraphFetchMsRef.current === 0 ||
        nowBefore - lastGraphFetchMsRef.current >= 5 * 60_000 ||
        lastPollStateKindRef.current !== 'ok';

      const req = {
        token: curToken ?? '',
        country: curCountry ?? '',
        accountId: curAccountId ?? '',
      };

      const res = needsFullGraph
        ? await getCGMGraphData(req)
        : await getCGMLiveReading(req);

      const fetchedNow = Date.now();

      if (res === null) {
        showErrorThrottled(t('UnableToFetchData'));
        // Keep last valid connection so transient network blips don't flicker;
        // once age >= signalLossMs, resolveSensorDisplayState automatically blanks the screen.
        setSnapshot((prev) =>
          prev.connection
            ? prev
            : { connection: lastValidConnectionRef.current, activeSensors: lastSensorsRef.current },
        );
        setNowMs(fetchedNow);
        setIsReady(true);
        lastPollStateKindRef.current = 'error';
        return computeNextPollDelayMs({ stateKind: 'error', nowMs: fetchedNow });
      }

      if (res && typeof res === 'object' && 'error' in res) {
        if (res.error === 'UNAUTHORIZED') {
          toast.error(t('SessionExpired'));
          clearSession();
          return 60_000;
        }
        if (res.error === 'RATE_LIMITED') {
          consecutiveRateLimitsRef.current += 1;
          setNowMs(fetchedNow);
          setIsReady(true);
          return computeNextPollDelayMs({
            stateKind: lastPollStateKindRef.current,
            lastReadingTsMs: lastValidReadingMsRef.current,
            nowMs: fetchedNow,
            consecutiveRateLimits: consecutiveRateLimitsRef.current,
            retryAfterSec: res.retryAfterSec,
          });
        }
        if (res.error === 'TERMS_REQUIRED') {
          showErrorThrottled(t('LibreTermsRequiredError'));
          lastPollStateKindRef.current = 'error';
        } else if (res.error === 'NO_CONNECTIONS') {
          showErrorThrottled(t('NoConnectionsFound'));
          lastValidConnectionRef.current = null;
          lastValidReadingMsRef.current = null;
          lastSensorsRef.current = [];
          setSnapshot({ connection: null, activeSensors: [] });
          lastPollStateKindRef.current = 'noSensor';
        } else {
          showErrorThrottled(res.message || t('UnableToFetchData'));
          lastPollStateKindRef.current = 'error';
        }
        setNowMs(fetchedNow);
        setIsReady(true);
        return computeNextPollDelayMs({
          stateKind: lastPollStateKindRef.current,
          nowMs: fetchedNow,
        });
      }

      consecutiveRateLimitsRef.current = 0;
      if (needsFullGraph) {
        lastGraphFetchMsRef.current = fetchedNow;
      }

      // Store only lightweight fields needed by the Dashboard to keep RAM minimal
      const slimConnection = {
        glucoseMeasurement: res.connection?.glucoseMeasurement ?? null,
        targetLow: res.connection?.targetLow,
        targetHigh: res.connection?.targetHigh,
        sensor: res.connection?.sensor ?? null,
      };
      const slimSensors =
        'activeSensors' in res && Array.isArray(res.activeSensors)
          ? res.activeSensors.map((entry: any) => ({
              sensor: entry?.sensor
                ? {
                    a: entry.sensor.a,
                    w: entry.sensor.w,
                    sn: entry.sensor.sn,
                    pt: entry.sensor.pt,
                  }
                : undefined,
            }))
          : lastSensorsRef.current;

      lastSensorsRef.current = slimSensors;

      const readingTs = slimConnection.glucoseMeasurement
        ? parseLibreTimestamp(
            slimConnection.glucoseMeasurement.FactoryTimestamp,
            slimConnection.glucoseMeasurement.Timestamp,
          )
        : null;

      if (readingTs) {
        lastValidConnectionRef.current = slimConnection;
        lastValidReadingMsRef.current = readingTs;
        noSensorSinceRef.current = null;
      } else if (noSensorSinceRef.current === null) {
        noSensorSinceRef.current = lastValidReadingMsRef.current ?? fetchedNow;
      }

      const nextState = resolveSensorDisplayState({
        connection: slimConnection,
        activeSensors: slimSensors,
        nowMs: fetchedNow,
        signalLossMinutes: clampSignalLossMinutes(
          useAlertStore.getState().signalLossMinutes,
        ),
      });
      lastPollStateKindRef.current = nextState.kind;

      setSnapshot({
        connection: slimConnection,
        activeSensors: slimSensors,
      });
      setNowMs(fetchedNow);
      setIsReady(true);

      if (res.patientName && !useReportStore.getState().patientName) {
        useReportStore.getState().setPatientName(res.patientName);
      }

      const graphArr = 'graphData' in res && Array.isArray(res.graphData) ? res.graphData : [];
      const readings = extractReadingsFromGraphResponse(
        res.connection,
        graphArr,
      );
      if (readings.length > 0) {
        const newest = readings[readings.length - 1];
        const saveKey = `${newest.timestampMs}:${newest.valueMgDl}:${readings.length}`;
        if (saveKey !== lastSavedKeyRef.current) {
          lastSavedKeyRef.current = saveKey;
          saveGlucoseReadings(readings).catch((err) => {
            console.error('Failed to save glucose history:', err);
          });
        }
      }

      return computeNextPollDelayMs({
        stateKind: nextState.kind,
        lastReadingTsMs: readingTs ?? lastValidReadingMsRef.current,
        nowMs: fetchedNow,
      });
    } catch (error) {
      console.error('Unable to getCGMGraphData: ', error);
      showErrorThrottled(t('FailedToLoadData'));
      const nowErr = Date.now();
      setNowMs(nowErr);
      setIsReady(true);
      lastPollStateKindRef.current = 'error';
      return computeNextPollDelayMs({ stateKind: 'error', nowMs: nowErr });
    }
  };

  useEffect(() => {
    setWindowPresentation('dashboard');

    getWindowMode()
      .then((mode) => {
        setCurrentWindowMode(mode);
        document.body.style.background =
          mode === 'overlayTransparent' ? 'transparent' : '';
      })
      .catch(() => {});

    getAlwaysOnTop()
      .then((pinned) => setIsPinned(pinned))
      .catch(() => {});

    const visibility = getTrayVisibility();
    setTrayVisibility(visibility);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const runLoop = async () => {
      const nextDelayMs = await populateGraphData();
      if (!cancelled) {
        timerId = setTimeout(runLoop, nextDelayMs);
      }
    };

    runLoop();
    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }, []);

  // Lightweight 15s tick: updates time ONLY when warmup countdown or signal-loss boundary needs it
  useEffect(() => {
    const tick = setInterval(() => {
      const now = Date.now();
      const shouldTick =
        displayState.kind === 'warmup' ||
        displayState.kind === 'signalLoss' ||
        displayState.kind === 'noSensor' ||
        (displayState.kind === 'ok' &&
          now - displayState.timestampMs >= signalLossMs - 30_000);

      if (shouldTick) {
        setNowMs(now);
      }
    }, 15_000);
    return () => clearInterval(tick);
  }, [displayState, signalLossMs]);

  useEffect(() => {
    if (!isReady) return;
    if (displayState.kind === 'ok') {
      const glucoseValue = getUserValue(displayState.valueMgDl);
      updateTrayNumber(
        glucoseValue,
        effective.low,
        effective.high,
        displayState.trendArrow,
        effective.urgentHigh,
        effective.urgentLow,
      );
    } else if (displayState.kind === 'warmup') {
      updateTrayStatus(
        t('SensorWarmupShort', { minutes: displayState.remainingMinutes }),
      );
    } else if (displayState.kind === 'signalLoss') {
      updateTrayStatus(t('SignalLostShort'));
    } else {
      updateTrayStatus(t('NoSensorShort'));
    }
  }, [
    isReady,
    displayState,
    effective.urgentLow,
    effective.low,
    effective.high,
    effective.urgentHigh,
    t,
  ]);

  const { dispatchAlert, dispatchSignalLossAlert } = useGlucoseAlerts();

  useEffect(() => {
    if (!isReady) return;

    if (displayState.kind === 'ok') {
      noSensorSinceRef.current = null;
      dispatchSignalLossAlert(false);
      dispatchAlert(
        displayState.valueMgDl,
        snapshot.connection?.targetLow,
        snapshot.connection?.targetHigh,
        displayState.timestampMs,
      );
      return;
    }

    if (displayState.kind === 'warmup') {
      noSensorSinceRef.current = null;
      dispatchSignalLossAlert(false);
      return;
    }

    if (displayState.kind === 'signalLoss') {
      dispatchSignalLossAlert(true);
      return;
    }

    // noSensor: alert once no signal persists for >= signalLossMinutes
    if (noSensorSinceRef.current === null) {
      noSensorSinceRef.current = lastValidReadingMsRef.current ?? nowMs;
    }
    const noSignalDurationMs = nowMs - noSensorSinceRef.current;
    dispatchSignalLossAlert(noSignalDurationMs >= signalLossMs);
  }, [
    isReady,
    displayState,
    nowMs,
    signalLossMs,
    snapshot.connection?.targetLow,
    snapshot.connection?.targetHigh,
    dispatchAlert,
    dispatchSignalLossAlert,
  ]);

  const openSettings = (path: string) => {
    openNewWindow(path, 1024, 768);
  };

  const handleTogglePin = async () => {
    const next = !isPinned;
    setIsPinned(next);
    try {
      const res = await setAlwaysOnTop(next);
      setIsPinned(res.alwaysOnTop);
    } catch {
      setIsPinned(!next);
    }
  };

  const getColor = (
    value: number,
    urgentLow: number,
    low: number,
    high: number,
    urgentHigh: number,
  ): string => {
    if (value < urgentLow) return 'bg-red-600';
    if (value < low) return 'bg-red-500';
    if (value > urgentHigh) return 'bg-orange-500';
    if (value > high) return 'bg-yellow-500';
    return 'bg-green-500';
  };

  if (!isReady) {
    return <LoadingScreen />;
  }

  const isTransparent = currentWindowMode === 'overlayTransparent';
  const activeBgClass =
    displayState.kind === 'ok'
      ? getColor(
          displayState.valueMgDl,
          effective.urgentLow,
          effective.low,
          effective.high,
          effective.urgentHigh,
        )
      : displayState.kind === 'warmup'
        ? 'bg-slate-700'
        : 'bg-slate-800';

  const iconDropShadow = isTransparent
    ? { filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.95))' }
    : undefined;

  const controls = (
    <div
      className={
        isTransparent
          ? 'flex items-center gap-0.5 shrink-0 no-draggable'
          : 'absolute top-1 right-1.5 z-10 flex items-center gap-0.5 no-draggable'
      }
    >
      <button
        type="button"
        title={
          isPinned ? t('UnpinAlwaysOnTopTooltip') : t('PinAlwaysOnTopTooltip')
        }
        aria-label={
          isPinned ? t('UnpinAlwaysOnTopTooltip') : t('PinAlwaysOnTopTooltip')
        }
        onClick={handleTogglePin}
        className={`outline-none p-[3px] rounded-md transition-all no-draggable ${
          isPinned
            ? isTransparent
              ? 'text-white hover:bg-white/20'
              : 'text-white bg-white/20 hover:bg-white/30'
            : 'text-white/60 hover:text-white hover:bg-white/20'
        }`}
      >
        {isPinned ? (
          <DrawingPinFilledIcon
            className="h-3.5 w-3.5"
            style={iconDropShadow}
          />
        ) : (
          <DrawingPinIcon className="h-3.5 w-3.5" style={iconDropShadow} />
        )}
      </button>

      {liveCloudReportUrl && (
        <button
          type="button"
          title={t('OpenLiveCloudReportBtn')}
          aria-label={t('OpenLiveCloudReportBtn')}
          onClick={() => openExternalUrl(liveCloudReportUrl)}
          className="outline-none text-white/85 hover:text-white hover:bg-white/20 p-[3px] rounded-md transition-all no-draggable"
        >
          <FileTextIcon className="h-3.5 w-3.5" style={iconDropShadow} />
        </button>
      )}

      <button
        type="button"
        title={t('DashboardSettingsTooltip')}
        aria-label={t('DashboardSettingsTooltip')}
        onClick={() => openSettings('/settings/general')}
        className="outline-none text-white/85 hover:text-white hover:bg-white/20 p-[3px] rounded-md transition-all no-draggable"
      >
        <GearIcon className="h-3.5 w-3.5" style={iconDropShadow} />
      </button>
    </div>
  );

  const renderReadingContent = () => {
    if (displayState.kind === 'ok') {
      return (
        <div className="flex items-center gap-2.5 min-w-0">
          <p
            className={`${
              isTransparent
                ? 'overlay-shadow text-xl leading-none'
                : 'overlay-reading-text text-2xl leading-none'
            } text-white font-semibold whitespace-nowrap`}
          >
            {`${getUserValue(displayState.valueMgDl)} ${getUserUnit()}`}
          </p>
          <div
            className={`flex justify-center items-center shrink-0 rounded-full ${
              isTransparent
                ? `h-7 w-7 ${activeBgClass}`
                : 'overlay-trend-circle h-7 w-7 bg-white/25'
            }`}
          >
            <TrendArrow
              className={
                isTransparent
                  ? 'h-5 w-5 text-white'
                  : 'overlay-trend-icon h-5 w-5 text-white'
              }
              trend={displayState.trendArrow}
            />
          </div>
        </div>
      );
    }

    if (displayState.kind === 'warmup') {
      return (
        <div
          className={`flex items-center gap-2 text-white/95 ${
            isTransparent ? 'overlay-shadow' : ''
          }`}
        >
          <ClockIcon className="h-4 w-4 shrink-0 text-sky-300" />
          <span
            className={
              isTransparent
                ? 'text-sm font-medium whitespace-nowrap'
                : 'text-base font-medium whitespace-nowrap'
            }
          >
            {t('SensorWarmupShort', { minutes: displayState.remainingMinutes })}
          </span>
        </div>
      );
    }

    if (displayState.kind === 'signalLoss') {
      return (
        <div
          className={`flex items-center gap-2 text-white/90 ${
            isTransparent ? 'overlay-shadow' : ''
          }`}
        >
          <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-amber-300" />
          <div className="flex flex-col leading-tight">
            <span
              className={
                isTransparent
                  ? 'text-sm font-medium whitespace-nowrap'
                  : 'text-base font-medium whitespace-nowrap'
              }
            >
              {t('SignalLostShort')}
            </span>
            {!isTransparent && (
              <span className="text-[11px] text-white/65">
                {t('SignalLostDurationHint', {
                  duration: formatCompactDuration(displayState.ageMinutes, {
                    d: t('DurationDayShort'),
                    h: t('DurationHourShort'),
                    m: t('MinutesUnit'),
                  }),
                })}
              </span>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        className={`flex items-center gap-2 text-white/75 ${
          isTransparent ? 'overlay-shadow' : ''
        }`}
      >
        <span
          className={
            isTransparent
              ? 'text-sm font-medium whitespace-nowrap'
              : 'text-base font-medium whitespace-nowrap'
          }
        >
          {t('NoSensorShort')}
        </span>
      </div>
    );
  };

  return (
    <BaseLayout
      className={`${
        isTransparent ? 'bg-transparent' : activeBgClass
      } h-screen min-h-0 overflow-hidden select-none draggable`}
    >
      {isTransparent ? (
        <div className="flex items-center justify-between w-screen h-screen px-2.5 gap-2 draggable">
          {renderReadingContent()}
          {controls}
        </div>
      ) : (
        <div className="relative flex items-center justify-center w-screen h-screen px-3 draggable overlay-card-root">
          {controls}
          <div className="flex items-center justify-center min-w-0">
            {renderReadingContent()}
          </div>
        </div>
      )}
    </BaseLayout>
  );
}
