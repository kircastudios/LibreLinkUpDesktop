import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  clampSignalLossMinutes,
  DEFAULT_SIGNAL_LOSS_MINUTES,
} from '@/lib/sensorStatus';

// Standard international clinical consensus defaults (ATTD / ADA: <54, 70-180, >250 mg/dL)
// Users can enable custom thresholds in Settings -> Alert (e.g. 70-240 mg/dL)
export const DEFAULT_THRESHOLDS = {
  urgentLow: 54,
  low: 70,
  high: 180,
  urgentHigh: 250,
} as const;

type AlertSettingsStore = {
  bringToFrontEnabled: boolean;
  flashWindowEnabled: boolean;
  shakeWindowEnabled: boolean;
  audioAlertEnabled: boolean;
  soundOnlyOnCritical: boolean;
  signalLossAlertEnabled: boolean;
  signalLossMinutes: number;
  useCustomSound: boolean;
  overrideThreshold: boolean;
  customTargetLow: number | null;
  customTargetHigh: number | null;
  useCustomThresholds: boolean;
  urgentLowThreshold: number;
  lowThreshold: number;
  highThreshold: number;
  urgentHighThreshold: number;
  setBringToFrontEnabled: (value: boolean) => void;
  setFlashWindowEnabled: (value: boolean) => void;
  setShakeWindowEnabled: (value: boolean) => void;
  setAudioAlertEnabled: (value: boolean) => void;
  setSoundOnlyOnCritical: (value: boolean) => void;
  setSignalLossAlertEnabled: (value: boolean) => void;
  setSignalLossMinutes: (value: number) => void;
  setUserCustomSoundEnabled: (value: boolean) => void;
  setOverrideThreshold: (value: boolean) => void;
  setCustomTargetLow: (value: number | null) => void;
  setCustomTargetHigh: (value: number | null) => void;
  setUseCustomThresholds: (value: boolean) => void;
  setUrgentLowThreshold: (value: number) => void;
  setLowThreshold: (value: number) => void;
  setHighThreshold: (value: number) => void;
  setUrgentHighThreshold: (value: number) => void;
};

export type AlertSeverity = 'normal' | 'outOfRange' | 'urgentHigh' | 'urgentLow';

export function evaluateAlertTrigger(
  glucoseLevel: number,
  thresholds: { urgentLow: number; low: number; high: number; urgentHigh: number },
  options: { audioAlertEnabled: boolean; soundOnlyOnCritical: boolean },
): { severity: AlertSeverity; isCritical: boolean; shouldPlaySound: boolean } {
  let severity: AlertSeverity = 'normal';
  if (glucoseLevel < thresholds.urgentLow) {
    severity = 'urgentLow';
  } else if (glucoseLevel > thresholds.urgentHigh) {
    severity = 'urgentHigh';
  } else if (glucoseLevel < thresholds.low || glucoseLevel > thresholds.high) {
    severity = 'outOfRange';
  }
  const isCritical = severity === 'urgentLow' || severity === 'urgentHigh';
  const shouldPlaySound =
    severity !== 'normal' &&
    options.audioAlertEnabled &&
    (!options.soundOnlyOnCritical || isCritical);
  return { severity, isCritical, shouldPlaySound };
}

export function getEffectiveThresholds(
  store: Pick<
    AlertSettingsStore,
    | 'useCustomThresholds'
    | 'urgentLowThreshold'
    | 'lowThreshold'
    | 'highThreshold'
    | 'urgentHighThreshold'
    | 'overrideThreshold'
    | 'customTargetLow'
    | 'customTargetHigh'
  >,
  sensorLow?: number | null,
  sensorHigh?: number | null,
) {
  const urgentLow = Number.isFinite(store.urgentLowThreshold)
    ? store.urgentLowThreshold
    : DEFAULT_THRESHOLDS.urgentLow;
  const urgentHigh = Number.isFinite(store.urgentHighThreshold)
    ? store.urgentHighThreshold
    : DEFAULT_THRESHOLDS.urgentHigh;

  const useCustom = store.useCustomThresholds ?? false;
  if (useCustom) {
    const low = Number.isFinite(store.lowThreshold)
      ? store.lowThreshold
      : DEFAULT_THRESHOLDS.low;
    const high = Number.isFinite(store.highThreshold)
      ? store.highThreshold
      : DEFAULT_THRESHOLDS.high;
    return { useCustom: true, urgentLow, low, high, urgentHigh };
  }

  if (store.overrideThreshold && store.customTargetLow && store.customTargetHigh) {
    return {
      useCustom: false,
      urgentLow,
      low: store.customTargetLow,
      high: store.customTargetHigh,
      urgentHigh,
    };
  }

  const effLow = sensorLow ?? DEFAULT_THRESHOLDS.low;
  const effHigh = sensorHigh ?? DEFAULT_THRESHOLDS.high;
  return {
    useCustom: false,
    urgentLow: Math.min(urgentLow, effLow),
    low: effLow,
    high: effHigh,
    urgentHigh: Math.max(urgentHigh, effHigh),
  };
}

const useAlertStore = create<AlertSettingsStore>()(
  persist(
    (set) => ({
      bringToFrontEnabled: true,
      flashWindowEnabled: true,
      shakeWindowEnabled: true,
      audioAlertEnabled: true,
      soundOnlyOnCritical: true,
      signalLossAlertEnabled: true,
      signalLossMinutes: DEFAULT_SIGNAL_LOSS_MINUTES,
      useCustomSound: false,
      overrideThreshold: false,
      customTargetLow: null,
      customTargetHigh: null,
      useCustomThresholds: false,
      urgentLowThreshold: DEFAULT_THRESHOLDS.urgentLow,
      lowThreshold: DEFAULT_THRESHOLDS.low,
      highThreshold: DEFAULT_THRESHOLDS.high,
      urgentHighThreshold: DEFAULT_THRESHOLDS.urgentHigh,
      setBringToFrontEnabled: (value: boolean) =>
        set(() => ({ bringToFrontEnabled: value })),
      setFlashWindowEnabled: (value: boolean) =>
        set(() => ({ flashWindowEnabled: value })),
      setShakeWindowEnabled: (value: boolean) =>
        set(() => ({ shakeWindowEnabled: value })),
      setAudioAlertEnabled: (value: boolean) =>
        set(() => ({ audioAlertEnabled: value })),
      setSoundOnlyOnCritical: (value: boolean) =>
        set(() => ({ soundOnlyOnCritical: value })),
      setSignalLossAlertEnabled: (value: boolean) =>
        set(() => ({ signalLossAlertEnabled: value })),
      setSignalLossMinutes: (value: number) =>
        set(() => ({ signalLossMinutes: clampSignalLossMinutes(value) })),
      setUserCustomSoundEnabled: (value: boolean) =>
        set(() => ({ useCustomSound: value })),
      setOverrideThreshold: (value: boolean) =>
        set(() => ({ overrideThreshold: value })),
      setCustomTargetLow: (value: number | null) =>
        set(() => ({ customTargetLow: value })),
      setCustomTargetHigh: (value: number | null) =>
        set(() => ({ customTargetHigh: value })),
      setUseCustomThresholds: (value: boolean) =>
        set(() => ({ useCustomThresholds: value, overrideThreshold: false })),
      setUrgentLowThreshold: (value: number) =>
        set(() => ({ urgentLowThreshold: value })),
      setLowThreshold: (value: number) =>
        set(() => ({ lowThreshold: value })),
      setHighThreshold: (value: number) =>
        set(() => ({ highThreshold: value })),
      setUrgentHighThreshold: (value: number) =>
        set(() => ({ urgentHighThreshold: value })),
    }),
    {
      name: 'alert-settings-storage',
      storage: createJSONStorage(() => localStorage),
      merge: (persistedState, currentState) => {
        const p = (persistedState as Partial<AlertSettingsStore>) || {};
        return {
          ...currentState,
          ...p,
          shakeWindowEnabled: p.shakeWindowEnabled ?? true,
          soundOnlyOnCritical: p.soundOnlyOnCritical ?? true,
          signalLossAlertEnabled: p.signalLossAlertEnabled ?? true,
          signalLossMinutes: clampSignalLossMinutes(
            p.signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES,
          ),
          useCustomThresholds: p.useCustomThresholds ?? p.overrideThreshold ?? false,
          overrideThreshold: false,
          urgentLowThreshold:
            p.urgentLowThreshold ?? DEFAULT_THRESHOLDS.urgentLow,
          lowThreshold:
            p.lowThreshold ?? p.customTargetLow ?? DEFAULT_THRESHOLDS.low,
          highThreshold:
            p.highThreshold ?? p.customTargetHigh ?? DEFAULT_THRESHOLDS.high,
          urgentHighThreshold:
            p.urgentHighThreshold ?? DEFAULT_THRESHOLDS.urgentHigh,
        };
      },
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'alert-settings-storage') {
      useAlertStore.persist.rehydrate();
    }
  });
}

export { useAlertStore };
