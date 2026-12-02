import { useCallback, useRef } from 'react';
import { getAlertSoundFile, triggerWarningAlert } from '@/lib/utils';
import { AudioManager } from '@/lib/AudioManager';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';

const STALE_READING_MS = 30 * 60 * 1000;
const NORMAL_ALERT_COOLDOWN_MS = 5 * 60 * 1000;
const URGENT_LOW_COOLDOWN_MS = 2 * 60 * 1000;

type AlertSeverity = 'normal' | 'outOfRange' | 'urgentLow';

export const useGlucoseAlerts = () => {
  const store = useAlertStore();
  const {
    bringToFrontEnabled,
    flashWindowEnabled,
    audioAlertEnabled,
    useCustomSound,
  } = store;

  const alertStateRef = useRef<{
    lastReadingMs: number | null;
    lastAlertTimeMs: number;
    lastSeverity: AlertSeverity;
  }>({
    lastReadingMs: null,
    lastAlertTimeMs: 0,
    lastSeverity: 'normal',
  });

  const dispatchAlert = useCallback(
    async (
      glucoseLevel: number,
      targetLow?: number,
      targetHigh?: number,
      readingTimestampMs?: number | null,
    ) => {
      try {
        if (!Number.isFinite(glucoseLevel)) return;

        const { urgentLow, low, high, urgentHigh } = getEffectiveThresholds(
          store,
          targetLow,
          targetHigh,
        );

        let severity: AlertSeverity = 'normal';
        if (glucoseLevel < urgentLow) {
          severity = 'urgentLow';
        } else if (
          glucoseLevel < low ||
          glucoseLevel > high ||
          glucoseLevel > urgentHigh
        ) {
          severity = 'outOfRange';
        }

        if (severity === 'normal') {
          alertStateRef.current = {
            lastReadingMs: readingTimestampMs ?? null,
            lastAlertTimeMs: 0,
            lastSeverity: 'normal',
          };
          return;
        }

        const nowMs = Date.now();
        if (
          readingTimestampMs != null &&
          Number.isFinite(readingTimestampMs) &&
          nowMs - readingTimestampMs > STALE_READING_MS
        ) {
          return;
        }

        const prev = alertStateRef.current;
        if (
          readingTimestampMs != null &&
          readingTimestampMs === prev.lastReadingMs &&
          severity === prev.lastSeverity
        ) {
          return;
        }

        const cooldown =
          severity === 'urgentLow'
            ? URGENT_LOW_COOLDOWN_MS
            : NORMAL_ALERT_COOLDOWN_MS;
        const escalated =
          severity === 'urgentLow' && prev.lastSeverity !== 'urgentLow';

        if (
          !escalated &&
          prev.lastAlertTimeMs > 0 &&
          nowMs - prev.lastAlertTimeMs < cooldown
        ) {
          return;
        }

        alertStateRef.current = {
          lastReadingMs: readingTimestampMs ?? null,
          lastAlertTimeMs: nowMs,
          lastSeverity: severity,
        };

        triggerWarningAlert({
          bringToFrontEnabled,
          flashWindowEnabled,
        });

        if (audioAlertEnabled) {
          const paths = await getAlertSoundFile();
          const audioManager = AudioManager.getInstance();

          if (useCustomSound && paths?.custom) {
            const customOk = await audioManager.playAudio(paths.custom);
            if (!customOk && paths?.default) {
              await audioManager.playAudio(paths.default);
            }
          } else if (paths?.default) {
            await audioManager.playAudio(paths.default);
          }
        }
      } catch (err) {
        console.error('Error in dispatchAlert:', err);
      }
    },
    [
      bringToFrontEnabled,
      flashWindowEnabled,
      audioAlertEnabled,
      useCustomSound,
      store.useCustomThresholds,
      store.urgentLowThreshold,
      store.lowThreshold,
      store.highThreshold,
      store.urgentHighThreshold,
      store.overrideThreshold,
      store.customTargetLow,
      store.customTargetHigh,
    ],
  );

  return { dispatchAlert };
};
