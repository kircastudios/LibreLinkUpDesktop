import axios from "axios"
import { ThemeType, useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { ToggleSwitch } from "@/components/ui/toggle-switch"
import SettingsLayout from "@/layouts/settings-layout"
import { useNavigate } from "react-router-dom"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useAuthStore } from "@/stores/auth"
import { useReportStore } from "@/stores/reportStore"
import { countries, languages, themes, resultUnits, windowModes } from "@/config/app"
import { detectSystemTimeZone, normalizeUnit } from "@/lib/reportGenerator"
import { getReportStrings } from "@/lib/reportI18n"
import { useTranslation } from "react-i18next"
import {
  sendRefreshPrimaryWindow,
  setWindowMode,
  getWindowMode,
  getTrayVisibility,
  setTrayVisibility,
  getSkipTaskbar,
  setSkipTaskbar,
  getAutoLaunch,
  setAutoLaunch,
  parseCloudWorkerUrl,
} from "@/lib/utils"
import { useEffect, useState, useCallback } from 'react';
import { toast } from "sonner"

export default function SettingsGeneralPage() {
  const navigate = useNavigate()
  const { i18n, t } = useTranslation()
  const language = useAuthStore((state) => state.language)
  const setLanguage = useAuthStore((state) => state.setLanguage)
  const country = useAuthStore((state) => state.country)
  const setCountry = useAuthStore((state) => state.setCountry)

  const resultUnit = useAuthStore((state) => state.resultUnit)
  const setResultUnit = useAuthStore((state) => state.setResultUnit)

  const { theme, setTheme } = useTheme()
  const setAndRefreshTheme = (nextTheme: ThemeType) => {
    setTheme(nextTheme)
  }

  const syncPrefsToCloud = useCallback((nextLang?: string, nextUnit?: string) => {
    const { cloudWorkerUrl, cloudApiSecret } = useReportStore.getState();
    const parsed = parseCloudWorkerUrl(cloudWorkerUrl);
    if (!parsed) return;
    const secret = cloudApiSecret.trim() || parsed.embeddedKey || '';
    if (!secret) return;

    const payload: Record<string, string> = {
      timeZone: detectSystemTimeZone(),
    };
    if (nextLang) {
      payload.lang = getReportStrings(nextLang).langCode;
    }
    if (nextUnit) {
      payload.unit = normalizeUnit(nextUnit);
    }

    axios
      .post(`${parsed.origin}/api/settings`, payload, {
        headers: { Authorization: `Bearer ${secret}` },
        timeout: 6000,
      })
      .catch(() => {});
  }, []);

  const setAndRefreshLanguage = (l: string) => {
    i18n.changeLanguage(l)
    setLanguage(l)
    syncPrefsToCloud(l, undefined)
    sendRefreshPrimaryWindow()
  }

  const handleSetCountry = (value: string) => {
    setCountry(value);
    sendRefreshPrimaryWindow();
  };

  const handleSetResultUnit = (value: string) => {
    setResultUnit(value);
    syncPrefsToCloud(undefined, value);
    sendRefreshPrimaryWindow();
  }

  const handleSetWindowMode = (value: string) => {
    setWindowMode(value);
  }

  const [currentWindowMode, setCurrentWindowMode] = useState<'overlay' | 'overlayTransparent'>('overlay');
  useEffect(() => {
    const fetchWindowMode = async () => {
      const mode = await getWindowMode();
      setCurrentWindowMode(mode);
    };
    fetchWindowMode();
  }, []);

  const [trayVisible, setTrayVisible] = useState<boolean>(true);

  useEffect(() => {
    const initializeTrayVisibility = () => {
      const visibility = getTrayVisibility();
      setTrayVisible(visibility);
    };

    initializeTrayVisibility();
  }, []);

  const handleToggleTray = useCallback(async (checked: boolean) => {
    setTrayVisible(checked);
    await setTrayVisibility(checked);
    if (checked) {
      sendRefreshPrimaryWindow();
    }
  }, []);

  const toggleSwitchKey = `tray-toggle-${trayVisible}`;

  const [skipTaskbar, setSkipTaskbarState] = useState<boolean>(true);

  useEffect(() => {
    getSkipTaskbar()
      .then((val) => setSkipTaskbarState(val))
      .catch(() => {});
  }, []);

  const handleToggleSkipTaskbar = useCallback(async (checked: boolean) => {
    setSkipTaskbarState(checked);
    try {
      const res = await setSkipTaskbar(checked);
      setSkipTaskbarState(res.skipTaskbar);
    } catch {
      setSkipTaskbarState(!checked);
    }
  }, []);

  const [autoLaunchSupported, setAutoLaunchSupported] = useState(true);
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(false);

  useEffect(() => {
    getAutoLaunch()
      .then((res) => {
        setAutoLaunchSupported(res.supported);
        setAutoLaunchEnabled(res.enabled);
      })
      .catch(() => {});
  }, []);

  const handleToggleAutoLaunch = useCallback(async (checked: boolean) => {
    setAutoLaunchEnabled(checked);
    const res = await setAutoLaunch(checked);
    if (!res.ok) {
      setAutoLaunchEnabled(!checked);
      toast.error(res.error || t('AutoLaunchFailedToast'));
      return;
    }
    setAutoLaunchEnabled(res.enabled);
  }, [t]);

  return (
    <SettingsLayout>
      <div className="space-y-6 pb-8">
        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Theme')}</p>
          <Select onValueChange={setAndRefreshTheme} value={theme}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("SelectTheme")} />
            </SelectTrigger>
            <SelectContent>
              {themes.map(item => (
                <SelectItem value={item.value} key={item.value}>
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Country')}</p>
          <Select onValueChange={handleSetCountry} defaultValue={country ?? ''}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("SelectCountry")} />
            </SelectTrigger>
            <SelectContent>
              {countries.map(coun => (
                <SelectItem value={coun.value} key={coun.value}>
                  {t(coun.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Language')}</p>
          <Select onValueChange={setAndRefreshLanguage} defaultValue={language ?? ''}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("SelectLanguage")} />
            </SelectTrigger>
            <SelectContent>
              {languages.map(lan => (
                <SelectItem value={lan.value} key={lan.value}>
                  {t(lan.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('WindowMode')}</p>
          <Select value={currentWindowMode} onValueChange={handleSetWindowMode}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("SelectMode")} />
            </SelectTrigger>
            <SelectContent>
              {windowModes.map(item => (
                <SelectItem value={item.value} key={item.value}>
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Unit')}</p>
          <Select onValueChange={handleSetResultUnit} defaultValue={resultUnit ?? 'mg/dL'}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("SelectUnit")} />
            </SelectTrigger>
            <SelectContent>
              {resultUnits.map(item => (
                <SelectItem value={item.value} key={item.value}>
                  {t(item.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-row justify-between gap-4">
          <p className="text-muted-foreground">{t('Show glucose values in tray')}</p>
          <ToggleSwitch
            key={toggleSwitchKey}
            checked={trayVisible}
            onChange={handleToggleTray}
          />
        </div>

        <div className="flex flex-row items-center justify-between gap-4">
          <div>
            <p className="text-muted-foreground">{t('HideFromTaskbar')}</p>
            <p className="text-xs text-muted-foreground/80">
              {t('HideFromTaskbarDesc')}
            </p>
          </div>
          <ToggleSwitch
            key={`taskbar-toggle-${skipTaskbar}`}
            checked={skipTaskbar}
            onChange={handleToggleSkipTaskbar}
          />
        </div>

        <div className="flex flex-row items-center justify-between gap-4">
          <div>
            <p className="text-muted-foreground">{t('LaunchAtStartup')}</p>
            <p className="text-xs text-muted-foreground/80">
              {autoLaunchSupported
                ? t('LaunchAtStartupDesc')
                : t('LaunchAtStartupUnsupported')}
            </p>
          </div>
          <ToggleSwitch
            key={`startup-toggle-${autoLaunchEnabled}`}
            checked={autoLaunchEnabled}
            onChange={handleToggleAutoLaunch}
            disabled={!autoLaunchSupported}
          />
        </div>

        <div className="pt-2 border-t border-border flex flex-row items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t('SetupWizardSectionTitle')}</p>
            <p className="text-xs text-muted-foreground">
              {t('SetupWizardSectionDesc')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/onboarding', { state: { fromSettings: true } })}
          >
            {t('RunSetupWizardBtn')}
          </Button>
        </div>
      </div>
    </SettingsLayout>
  )
}
