import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BaseLayout } from '@/layouts/base-layout';
import { useAuthStore } from '@/stores/auth';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';
import { useReportStore } from '@/stores/reportStore';
import { getCGMGraphData } from '@/lib/linkup';
import { extractMgDl, extractReadingsFromGraphResponse, parseLibreTimestamp } from '@/lib/history';
import { TrendArrow } from '@/components/ui/trend-arrow';
import { FileTextIcon, GearIcon } from '@radix-ui/react-icons';
import { LoadingScreen } from '@/components/ui/loading';
import { toast } from 'sonner';
import {
  openNewWindow,
  getUserValue,
  getUserUnit,
  getLocalStorageWindowMode,
  setWindowMode,
  updateTrayNumber,
  getTrayVisibility,
  setTrayVisibility,
  saveGlucoseReadings,
} from '@/lib/utils';
import { useGlucoseAlerts } from '@/hooks/useGlucoseAlerts';
import { useClearSession } from '@/hooks/session';

export default function DashboardPage() {
  const { t } = useTranslation();
  const { clearSession } = useClearSession();
  const alertStore = useAlertStore();
  const [graphData, setGraphData] = useState<any>({});
  const [isReady, setIsReady] = useState(false);

  const effective = getEffectiveThresholds(
    alertStore,
    graphData?.targetLow,
    graphData?.targetHigh,
  );

  const currentMgDl = extractMgDl(graphData?.glucoseMeasurement);

  const updateTrayManually = () => {
    if (currentMgDl !== null) {
      const glucoseValue = getUserValue(currentMgDl);
      updateTrayNumber(
        glucoseValue,
        effective.low,
        effective.high,
        graphData.glucoseMeasurement?.TrendArrow,
        effective.urgentHigh,
        effective.urgentLow,
      );
    } else {
      console.log('No glucose data available for tray update');
    }
  };

  const populateGraphData = async () => {
    try {
      const {
        token: curToken,
        country: curCountry,
        accountId: curAccountId,
      } = useAuthStore.getState();
      const res = await getCGMGraphData({
        token: curToken ?? '',
        country: curCountry ?? '',
        accountId: curAccountId ?? '',
      });

      if (res === null) {
        setTimeout(() => {
          toast.error(t('UnableToFetchData'));
        }, 100);
        setGraphData({});
        setIsReady(true);
        return;
      }

      if (res && typeof res === 'object' && 'error' in res) {
        if (res.error === 'UNAUTHORIZED') {
          toast.error(t('SessionExpired'));
          clearSession();
          return;
        }
        setTimeout(() => {
          if (res.error === 'NO_CONNECTIONS') {
            toast.error(t('NoConnectionsFound'));
          } else {
            toast.error(t('UnableToFetchData'));
          }
        }, 100);
        setGraphData({});
        setIsReady(true);
        return;
      }

      setGraphData(res.connection);
      setIsReady(true);

      if (res.patientName && !useReportStore.getState().patientName) {
        useReportStore.getState().setPatientName(res.patientName);
      }

      const readings = extractReadingsFromGraphResponse(
        res.connection,
        res.graphData,
      );
      if (readings.length > 0) {
        saveGlucoseReadings(readings).catch((err) => {
          console.error('Failed to save glucose history:', err);
        });
      }
    } catch (error) {
      console.log('Unable to getCGMGraphData: ', error);
      setTimeout(() => {
        toast.error(t('FailedToLoadData'));
      }, 100);
      setGraphData({});
      setIsReady(true);
    }
  };

  const getColor = (
    value: number,
    low: number,
    high: number,
    urgentHigh: number,
  ): string => {
    if (value < low) {
      return 'bg-red-500';
    }

    if (value > urgentHigh) {
      return 'bg-orange-500';
    }

    if (value > high && value <= urgentHigh) {
      return 'bg-yellow-500';
    }

    return 'bg-green-500';
  };

  useEffect(() => {
    populateGraphData();

    const interval = setInterval(() => {
      populateGraphData();
    }, 1000 * 60);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    updateTrayManually();
  }, [
    graphData,
    effective.urgentLow,
    effective.low,
    effective.high,
    effective.urgentHigh,
  ]);

  useEffect(() => {
    const initializeTray = () => {
      const visibility = getTrayVisibility();

      if (visibility) {
        setTrayVisibility(true);
      } else {
        setTrayVisibility(false);
      }

      updateTrayManually();
    };

    initializeTray();
  }, []);

  const openSettings = (path: string) => {
    openNewWindow(path, 1024, 768);
  };

  const [currentWindowMode, setCurrentWindowMode] = useState<null | string>(
    null,
  );
  useEffect(() => {
    const fetchWindowMode = async () => {
      const mode = await getLocalStorageWindowMode();
      setCurrentWindowMode(mode);

      if (mode === 'overlayTransparent') {
        document.body.style.background = 'transparent';
      } else {
        document.body.style.background = '';
      }
    };
    fetchWindowMode();
  }, []);

  const changeToWindowedMode = () => {
    setWindowMode('windowed');
  };

  const { dispatchAlert } = useGlucoseAlerts();

  useEffect(() => {
    if (currentMgDl !== null) {
      const readingTs = parseLibreTimestamp(
        graphData?.glucoseMeasurement?.FactoryTimestamp,
        graphData?.glucoseMeasurement?.Timestamp,
      );
      dispatchAlert(
        currentMgDl,
        graphData?.targetLow,
        graphData?.targetHigh,
        readingTs,
      );
    }
  }, [graphData]);

  if (!isReady) {
    return <LoadingScreen />;
  }

  const activeBgClass =
    currentMgDl === null
      ? 'bg-slate-600'
      : getColor(
          currentMgDl,
          effective.low,
          effective.high,
          effective.urgentHigh,
        );

  return (
    <BaseLayout
      className={`${
        currentWindowMode === 'overlayTransparent'
          ? 'transparent'
          : activeBgClass
      } flex justify-center items-center draggable`}
    >
      {currentWindowMode === 'windowed' ? (
        <div className="absolute 2xs:top-5 2xs:right-5 right-0 top-0 flex items-center gap-1 no-draggable">
          <button
            title={t('DashboardReportTooltip')}
            onClick={() => openSettings('/settings/report')}
            className="outline-none hover:bg-white/20 p-2 rounded-md transition-all no-draggable"
          >
            <FileTextIcon className="text-white 2xs:h-6 2xs:w-6 w-4 h-4" />
          </button>
          <button
            title={t('DashboardSettingsTooltip')}
            onClick={() => openSettings('/settings/general')}
            className="outline-none hover:bg-white/20 p-2 rounded-md transition-all no-draggable"
          >
            <GearIcon className="text-white 2xs:h-6 2xs:w-6 w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="absolute 2xs:top-2 2xs:right-2 md:top-5 md:right-5 right-0 top-0 flex items-center gap-0.5 no-draggable">
          <button
            title={t('DashboardReportTooltip')}
            onClick={() => openSettings('/settings/report')}
            className="outline-none hover:bg-white/20 p-1.5 2xs:p-2 rounded-md transition-all no-draggable"
          >
            <FileTextIcon
              className="text-white 2xs:h-5 2xs:w-5 w-4 h-4"
              style={
                currentWindowMode === 'overlayTransparent'
                  ? { filter: 'drop-shadow(1px 1px 2px rgba(0,0,0,0.9))' }
                  : undefined
              }
            />
          </button>
          <button
            title={t('SwitchToWindowedTooltip')}
            onClick={() => changeToWindowedMode()}
            className="outline-none hover:bg-white/20 p-1.5 2xs:p-2 rounded-md transition-all no-draggable"
          >
            <div className="">
              <svg
                width="15"
                height="15"
                viewBox="0 0 15 15"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="text-white 2xs:h-6 2xs:w-6 w-4 h-4"
              >
                <defs>
                  <filter
                    id="pathShadow"
                    x="-50%"
                    y="-50%"
                    width="200%"
                    height="200%"
                  >
                    <feDropShadow
                      dx="2"
                      dy="1"
                      stdDeviation="2"
                      floodColor="rgba(0, 0, 0, 0.9)"
                    />
                  </filter>
                </defs>

                <path
                  d="M2 2.5C2 2.22386 2.22386 2 2.5 2H5.5C5.77614 2 6 2.22386 6 2.5C6 2.77614 5.77614 3 5.5 3H3V5.5C3 5.77614 2.77614 6 2.5 6C2.22386 6 2 5.77614 2 5.5V2.5ZM9 2.5C9 2.22386 9.22386 2 9.5 2H12.5C12.7761 2 13 2.22386 13 2.5V5.5C13 5.77614 12.7761 6 12.5 6C12.2239 6 12 5.77614 12 5.5V3H9.5C9.22386 3 9 2.77614 9 2.5ZM2.5 9C2.77614 9 3 9.22386 3 9.5V12H5.5C5.77614 12 6 12.2239 6 12.5C6 12.7761 5.77614 13 5.5 13H2.5C2.22386 13 2 12.7761 2 12.5V9.5C2 9.22386 2.22386 9 2.5 9ZM12.5 9C12.7761 9 13 9.22386 13 9.5V12.5C13 12.7761 12.7761 13 12.5 13H9.5C9.22386 13 9 12.7761 9 12.5C9 12.2239 9.22386 12 9.5 12H12V9.5C12 9.22386 12.2239 9 12.5 9Z"
                  fill="currentColor"
                  fillRule="evenodd"
                  clipRule="evenodd"
                  filter="url(#pathShadow)"
                />
              </svg>
            </div>
          </button>
        </div>
      )}
      <div
        className={`flex items-center gap-3 ${
          currentWindowMode === 'overlayTransparent' ? 'pr-12' : ''
        }`}
      >
        <p
          className={`${
            currentWindowMode === 'overlayTransparent' ? 'overlay-shadow' : ''
          } text-white font-semibold xs:text-3xl text-xl`}
        >
          {currentMgDl !== null
            ? `${getUserValue(currentMgDl)} ${getUserUnit()}`
            : `-- ${getUserUnit()}`}
        </p>
        <div
          className={`flex justify-center items-center xs:h-12 xs:w-12 h-6 w-6 rounded-full ${
            currentWindowMode === 'overlayTransparent'
              ? activeBgClass
              : 'bg-white/25'
          }`}
        >
          <TrendArrow
            className="h-9 w-9 text-white"
            trend={graphData?.glucoseMeasurement?.TrendArrow ?? 3}
          />
        </div>
      </div>
    </BaseLayout>
  );
}
