import { useCallback } from 'react';
import { getAlertSoundFile, triggerWarningAlert } from '@/lib/utils';
import { AudioManager } from '@/lib/AudioManager';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';

export const useGlucoseAlerts = () => {
  const store = useAlertStore();
  const {
    bringToFrontEnabled,
    flashWindowEnabled,
    audioAlertEnabled,
    useCustomSound,
  } = store;

  const dispatchAlert = useCallback(
    async (
      glucoseLevel: number,
      targetLow?: number,
      targetHigh?: number,
    ) => {
      try {
        if (glucoseLevel === undefined || glucoseLevel === null) return;

        const { urgentLow, low, high, urgentHigh } = getEffectiveThresholds(
          store,
          targetLow,
          targetHigh,
        );

        const isOutOfRange =
          glucoseLevel < urgentLow ||
          glucoseLevel < low ||
          glucoseLevel > high ||
          glucoseLevel > urgentHigh;

        if (isOutOfRange) {
          triggerWarningAlert({
            bringToFrontEnabled,
            flashWindowEnabled,
          });

          if (audioAlertEnabled) {
            const paths = await getAlertSoundFile();

            let audioFilePath = paths.default;
            if (useCustomSound && paths?.custom) {
              audioFilePath = paths.custom;
            }

            if (audioFilePath) {
              const audioManager = AudioManager.getInstance();
              await audioManager.playAudio(audioFilePath);
            }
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
