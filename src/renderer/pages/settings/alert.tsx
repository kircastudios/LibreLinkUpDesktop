import React, { useEffect, useState } from 'react';
import { ToggleSwitch } from '@/components/ui/toggle-switch';
import SettingsLayout from '@/layouts/settings-layout';
import { DEFAULT_THRESHOLDS, useAlertStore } from '@/stores/alertStore';
import {
  clampSignalLossMinutes,
  DEFAULT_SIGNAL_LOSS_MINUTES,
  MAX_SIGNAL_LOSS_MINUTES,
  MIN_SIGNAL_LOSS_MINUTES,
} from '@/lib/sensorStatus';
import { useTranslation } from 'react-i18next';
import {
  uploadCustomAlertSoundFile,
  sendRefreshPrimaryWindow,
} from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

function toMmol(mgdl: number): string {
  if (!Number.isFinite(mgdl) || mgdl <= 0) return '-';
  return (mgdl / 18.0182).toFixed(1);
}

export default function SettingsAlertPage() {
  const { t } = useTranslation();

  const {
    bringToFrontEnabled,
    flashWindowEnabled,
    shakeWindowEnabled,
    audioAlertEnabled,
    soundOnlyOnCritical,
    signalLossAlertEnabled,
    signalLossMinutes,
    useCustomSound,
    useCustomThresholds,
    urgentLowThreshold,
    lowThreshold,
    highThreshold,
    urgentHighThreshold,
    setBringToFrontEnabled,
    setFlashWindowEnabled,
    setShakeWindowEnabled,
    setAudioAlertEnabled,
    setSoundOnlyOnCritical,
    setSignalLossAlertEnabled,
    setSignalLossMinutes,
    setUserCustomSoundEnabled,
    setUseCustomThresholds,
    setUrgentLowThreshold,
    setLowThreshold,
    setHighThreshold,
    setUrgentHighThreshold,
  } = useAlertStore();

  const [uLowStr, setULowStr] = useState(
    String(urgentLowThreshold ?? DEFAULT_THRESHOLDS.urgentLow),
  );
  const [lowStr, setLowStr] = useState(
    String(lowThreshold ?? DEFAULT_THRESHOLDS.low),
  );
  const [highStr, setHighStr] = useState(
    String(highThreshold ?? DEFAULT_THRESHOLDS.high),
  );
  const [uHighStr, setUHighStr] = useState(
    String(urgentHighThreshold ?? DEFAULT_THRESHOLDS.urgentHigh),
  );
  const [signalLossStr, setSignalLossStr] = useState(
    String(
      clampSignalLossMinutes(signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES),
    ),
  );

  useEffect(() => {
    setULowStr(String(urgentLowThreshold ?? DEFAULT_THRESHOLDS.urgentLow));
    setLowStr(String(lowThreshold ?? DEFAULT_THRESHOLDS.low));
    setHighStr(String(highThreshold ?? DEFAULT_THRESHOLDS.high));
    setUHighStr(String(urgentHighThreshold ?? DEFAULT_THRESHOLDS.urgentHigh));
  }, [
    urgentLowThreshold,
    lowThreshold,
    highThreshold,
    urgentHighThreshold,
  ]);

  useEffect(() => {
    setSignalLossStr(
      String(
        clampSignalLossMinutes(
          signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES,
        ),
      ),
    );
  }, [signalLossMinutes]);

  const commitSignalLossInput = () => {
    const clamped = clampSignalLossMinutes(signalLossStr);
    setSignalLossMinutes(clamped);
    setSignalLossStr(String(clamped));
  };

  const handleApplyChanges = () => {
    const uLow = Number(uLowStr);
    const low = Number(lowStr);
    const high = Number(highStr);
    const uHigh = Number(uHighStr);

    if (
      !Number.isFinite(uLow) ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      !Number.isFinite(uHigh) ||
      uLow < 30 ||
      uHigh > 500
    ) {
      toast.error(t('ThresholdInvalidNumbers'));
      return;
    }

    if (!(uLow < low && low < high && high < uHigh)) {
      toast.error(t('ThresholdInvalidOrder'));
      return;
    }

    setUrgentLowThreshold(Math.round(uLow));
    setLowThreshold(Math.round(low));
    setHighThreshold(Math.round(high));
    setUrgentHighThreshold(Math.round(uHigh));
    sendRefreshPrimaryWindow();
    toast.success(t('ThresholdsSavedToast'));
  };

  const handleResetDefaults = () => {
    setUrgentLowThreshold(DEFAULT_THRESHOLDS.urgentLow);
    setLowThreshold(DEFAULT_THRESHOLDS.low);
    setHighThreshold(DEFAULT_THRESHOLDS.high);
    setUrgentHighThreshold(DEFAULT_THRESHOLDS.urgentHigh);
    setULowStr(String(DEFAULT_THRESHOLDS.urgentLow));
    setLowStr(String(DEFAULT_THRESHOLDS.low));
    setHighStr(String(DEFAULT_THRESHOLDS.high));
    setUHighStr(String(DEFAULT_THRESHOLDS.urgentHigh));
    sendRefreshPrimaryWindow();
    toast.success(t('ThresholdsResetToast'));
  };

  const uploadCustomAlertSound = async () => {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.mp3';
    fileInput.onchange = async (event) => {
      const target = event.target as HTMLInputElement;
      const file = target?.files ? target.files[0] : null;
      if (file) {
        const reader = new FileReader();
        reader.onload = async () => {
          if (reader.result) {
            try {
              const arrayBuffer = reader.result as ArrayBuffer;
              const uint8Array = new Uint8Array(arrayBuffer);
              await uploadCustomAlertSoundFile(Array.from(uint8Array));
              toast.success(t('CustomSoundUploadedToast'));
            } catch (err: any) {
              console.error('uploadCustomAlertSound failed:', err);
              toast.error(err?.message || t('FailedToLoadData'));
            }
          }
        };

        reader.onerror = () => {
          console.error('uploadCustomAlertSound:', reader.error);
        };

        reader.readAsArrayBuffer(file);
      }
    };
    fileInput.click();
  };

  return (
    <SettingsLayout>
      <div className="space-y-6 pb-8">
        <div className="rounded-lg border border-border p-4 space-y-4">
          <div className="flex flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold">
                {t('CustomAlertThresholdsTitle')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('CustomAlertThresholdsDesc')}
              </p>
            </div>
            <ToggleSwitch
              checked={useCustomThresholds ?? false}
              onChange={(checked) => {
                setUseCustomThresholds(checked);
                sendRefreshPrimaryWindow();
              }}
            />
          </div>

          {(useCustomThresholds ?? false) && (
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-foreground/60 text-xs mb-1">
                    {t('UrgentLowLabel')}
                  </p>
                  <Input
                    type="number"
                    min={30}
                    max={120}
                    value={uLowStr}
                    onChange={(e) => setULowStr(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    ≈ {toMmol(Number(uLowStr))} {t('mmol/L')}
                  </p>
                </div>

                <div>
                  <p className="text-foreground/60 text-xs mb-1">
                    {t('TargetLowLabel')}
                  </p>
                  <Input
                    type="number"
                    min={40}
                    max={160}
                    value={lowStr}
                    onChange={(e) => setLowStr(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    ≈ {toMmol(Number(lowStr))} {t('mmol/L')}
                  </p>
                </div>

                <div>
                  <p className="text-foreground/60 text-xs mb-1">
                    {t('TargetHighLabel')}
                  </p>
                  <Input
                    type="number"
                    min={120}
                    max={400}
                    value={highStr}
                    onChange={(e) => setHighStr(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    ≈ {toMmol(Number(highStr))} {t('mmol/L')} ({t('GreenUpToHint')})
                  </p>
                </div>

                <div>
                  <p className="text-foreground/60 text-xs mb-1">
                    {t('UrgentHighLabel')}
                  </p>
                  <Input
                    type="number"
                    min={150}
                    max={500}
                    value={uHighStr}
                    onChange={(e) => setUHighStr(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    ≈ {toMmol(Number(uHighStr))} {t('mmol/L')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <Button onClick={handleApplyChanges}>
                  {t('SaveAndApplyThresholds')}
                </Button>
                <Button variant="outline" onClick={handleResetDefaults}>
                  {t('ResetDefaultThresholds')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-border p-4 space-y-4">
          <div className="flex flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold">
                {t('SignalLossAlertTitle')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('SignalLossAlertDesc', {
                  minutes: clampSignalLossMinutes(
                    signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES,
                  ),
                })}
              </p>
            </div>
            <ToggleSwitch
              checked={signalLossAlertEnabled ?? true}
              onChange={(checked) => setSignalLossAlertEnabled(checked)}
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-border">
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-foreground/70">
                {t('SignalLossTimeoutLabel')}
              </p>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  className="w-20 h-8 text-center"
                  min={MIN_SIGNAL_LOSS_MINUTES}
                  max={MAX_SIGNAL_LOSS_MINUTES}
                  value={signalLossStr}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setSignalLossStr(raw);
                    const v = Number(raw);
                    if (
                      raw.trim() !== '' &&
                      Number.isFinite(v) &&
                      v >= MIN_SIGNAL_LOSS_MINUTES &&
                      v <= MAX_SIGNAL_LOSS_MINUTES
                    ) {
                      setSignalLossMinutes(v);
                    }
                  }}
                  onBlur={commitSignalLossInput}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitSignalLossInput();
                  }}
                />
                <span className="text-xs text-muted-foreground">
                  {t('MinutesUnit')}
                </span>
              </div>
            </div>

            <input
              type="range"
              min={MIN_SIGNAL_LOSS_MINUTES}
              max={MAX_SIGNAL_LOSS_MINUTES}
              step={1}
              value={clampSignalLossMinutes(
                signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES,
              )}
              onChange={(e) => setSignalLossMinutes(Number(e.target.value))}
              className="w-full accent-primary cursor-pointer"
            />

            <div className="flex flex-wrap gap-1.5">
              {[5, 10, 15, 30, 45, 60].map((m) => {
                const active =
                  clampSignalLossMinutes(
                    signalLossMinutes ?? DEFAULT_SIGNAL_LOSS_MINUTES,
                  ) === m;
                return (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setSignalLossMinutes(m)}
                  >
                    {m} {t('MinutesUnit')}
                  </Button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="text-muted-foreground text-sm">{t('ALERT_DESCRIPTION')}</div>

        <div className="flex flex-row items-center justify-between gap-4">
          <div>
            <p className="text-muted-foreground">{t('Bring Window to Front')}</p>
            <p className="text-xs text-muted-foreground/80">
              {t('BringToFrontNoFocusDesc')}
            </p>
          </div>
          <ToggleSwitch
            checked={bringToFrontEnabled}
            onChange={(checked) => setBringToFrontEnabled(checked)}
          />
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('ShakeWindowLabel')}</p>
          <ToggleSwitch
            checked={shakeWindowEnabled ?? true}
            onChange={(checked) => setShakeWindowEnabled(checked)}
          />
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Flash Window')}</p>
          <ToggleSwitch
            checked={flashWindowEnabled}
            onChange={(checked) => setFlashWindowEnabled(checked)}
          />
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Play Sound')}</p>
          <ToggleSwitch
            checked={audioAlertEnabled}
            onChange={(checked) => setAudioAlertEnabled(checked)}
          />
        </div>

        {audioAlertEnabled && (
          <div className="flex flex-row items-center justify-between gap-4">
            <div>
              <p className="text-muted-foreground">{t('SoundOnlyOnCritical')}</p>
              <p className="text-xs text-muted-foreground/80">
                {t('SoundOnlyOnCriticalDesc', {
                  uLow: urgentLowThreshold ?? DEFAULT_THRESHOLDS.urgentLow,
                  uHigh: urgentHighThreshold ?? DEFAULT_THRESHOLDS.urgentHigh,
                })}
              </p>
            </div>
            <ToggleSwitch
              checked={soundOnlyOnCritical ?? true}
              onChange={(checked) => setSoundOnlyOnCritical(checked)}
            />
          </div>
        )}

        {audioAlertEnabled && (
          <div className="flex flex-row justify-between gap-4">
            <p className="text-muted-foreground">{t('Use Custom Sound')}</p>
            <ToggleSwitch
              checked={useCustomSound}
              onChange={(checked) => setUserCustomSoundEnabled(checked)}
            />
          </div>
        )}

        {audioAlertEnabled && useCustomSound && (
          <div className="flex flex-row justify-between gap-4">
            <Button onClick={uploadCustomAlertSound}>
              {t('Upload Sound')}
            </Button>
          </div>
        )}
      </div>
    </SettingsLayout>
  );
}
