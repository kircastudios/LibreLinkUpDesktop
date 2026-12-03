import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { PublicLayout } from '@/layouts/public-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleSwitch } from '@/components/ui/toggle-switch';
import { CloudflareWizard } from '@/components/cloudflare-wizard';
import { countries, languages, resultUnits } from '@/config/app';
import { getAuthToken } from '@/lib/linkup';
import { useAuthStore } from '@/stores/auth';
import { useReportStore } from '@/stores/reportStore';
import { useAlertStore } from '@/stores/alertStore';
import {
  getAutoLaunch,
  getLocalStorageWindowMode,
  parseCloudWorkerUrl,
  sendRefreshPrimaryWindow,
  setAutoLaunch,
  setWindowMode,
} from '@/lib/utils';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BellIcon,
  CheckCircledIcon,
  ExclamationTriangleIcon,
  EyeClosedIcon,
  EyeOpenIcon,
  FileTextIcon,
  GlobeIcon,
  LockClosedIcon,
  RocketIcon,
} from '@radix-ui/react-icons';
import { toast } from 'sonner';
import logo from '../../../assets/logo.png';

type CloudChoice = 'none' | 'wizard' | 'manual';

export default function OnboardingPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const fromSettings = Boolean((location.state as { fromSettings?: boolean } | null)?.fromSettings);

  const token = useAuthStore((s) => s.token);
  const storedCountry = useAuthStore((s) => s.country);
  const storedLang = useAuthStore((s) => s.language);
  const resultUnit = useAuthStore((s) => s.resultUnit);
  const setLanguage = useAuthStore((s) => s.setLanguage);
  const setResultUnit = useAuthStore((s) => s.setResultUnit);
  const login = useAuthStore((s) => s.login);
  const setOnboardingCompleted = useAuthStore((s) => s.setOnboardingCompleted);

  const {
    cloudWorkerUrl,
    cloudApiSecret,
    setCloudWorkerUrl,
    setCloudApiSecret,
  } = useReportStore();
  const urgentLowThreshold = useAlertStore((s) => s.urgentLowThreshold);
  const urgentHighThreshold = useAlertStore((s) => s.urgentHighThreshold);

  const initialLang =
    storedLang ||
    (languages.some((l) => l.value === i18n.language) ? i18n.language : 'en');

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedLang, setSelectedLang] = useState(initialLang);
  const [selectedUnit, setSelectedUnit] = useState(resultUnit || 'mg/dL');

  // LibreLinkUp credentials in Step 2 (password stays ONLY in component memory for Step 3 prefill)
  const [libreEmail, setLibreEmail] = useState('');
  const [librePassword, setLibrePassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [libreRegion, setLibreRegion] = useState(
    storedCountry && countries.some((c) => c.value === storedCountry)
      ? storedCountry
      : 'global',
  );
  const [showCredGuide, setShowCredGuide] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [forceRelogin, setForceRelogin] = useState(false);

  // Cloud choice in Step 3
  const [cloudChoice, setCloudChoice] = useState<CloudChoice>(
    cloudWorkerUrl.trim() ? 'manual' : 'none',
  );
  const [manualUrl, setManualUrl] = useState(cloudWorkerUrl);
  const [manualSecret, setManualSecret] = useState(cloudApiSecret);
  const [isTestingManual, setIsTestingManual] = useState(false);

  // Startup toggle in Step 4
  const [autoLaunchSupported, setAutoLaunchSupported] = useState(true);
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(false);

  useEffect(() => {
    getLocalStorageWindowMode()
      .then((mode) => {
        if (mode && mode !== 'windowed') {
          setWindowMode('windowed');
        }
      })
      .catch(() => {});

    getAutoLaunch()
      .then((res) => {
        setAutoLaunchSupported(res.supported);
        setAutoLaunchEnabled(res.enabled);
      })
      .catch(() => {});
  }, []);

  const handleLanguageChange = (val: string) => {
    setSelectedLang(val);
    setLanguage(val);
    i18n.changeLanguage(val);
  };

  const handleUnitChange = (val: string) => {
    setSelectedUnit(val);
    setResultUnit(val);
  };

  const handleStep2Login = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailClean = libreEmail.trim();
    if (!emailClean || !librePassword) {
      toast.error(t('CfWizLibreCredsRequired'));
      return;
    }

    setIsLoggingIn(true);
    try {
      const authData = (await getAuthToken({
        country: libreRegion,
        username: emailClean,
        password: librePassword,
      })) as {
        token?: string;
        accountId?: string;
        accountCountry?: string;
        error?: number;
      };

      if (authData && !authData.error && authData.token) {
        const accountId = authData.accountId || '';
        const accountCountry = authData.accountCountry || libreRegion;
        setLibreRegion(accountCountry);
        login(authData.token, accountCountry, selectedLang, accountId);
        setForceRelogin(false);
        toast.success(t('OnbAccountConnected'));
        setStep(3);
      } else if (authData?.error === 4) {
        toast.error(t('LoginErrorPrivacy'));
      } else if (authData?.error === 2) {
        toast.error(t('LoginErrorInvalidCredentials'));
      } else {
        toast.error(t('LoginErrorAuthFailed'));
      }
    } catch (error: any) {
      if (error?.response?.status) {
        toast.error(
          t('LoginErrorServer', {
            status: error.response.status,
            message: error.response.statusText || 'Error',
          }),
        );
      } else if (
        error?.code === 'ECONNABORTED' ||
        error?.message?.includes('timeout')
      ) {
        toast.error(t('LoginErrorTimeout'));
      } else {
        toast.error(t('LoginErrorNoConnection'));
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleManualConnect = async () => {
    const parsed = parseCloudWorkerUrl(manualUrl);
    if (!manualUrl.trim()) {
      toast.error(t('CloudUrlMissingError'));
      return;
    }
    if (!parsed) {
      toast.error(t('CloudUrlHttpsError'));
      return;
    }

    const secret = manualSecret.trim() || parsed.embeddedKey || '';
    setIsTestingManual(true);
    try {
      const headers: Record<string, string> = {};
      if (secret) headers.Authorization = `Bearer ${secret}`;
      await axios.get(`${parsed.origin}/api/status`, {
        headers,
        timeout: 12000,
      });
      setCloudWorkerUrl(parsed.origin);
      setCloudApiSecret(secret);
      toast.success(t('OnbCloudManualConnected'));
      setStep(4);
    } catch (err: any) {
      if (err?.response?.status === 401) {
        toast.error(t('CloudAuthError'));
      } else {
        toast.error(
          t('CloudSyncFailed', { message: err?.message || 'Error' }),
        );
      }
    } finally {
      setIsTestingManual(false);
    }
  };

  const handleToggleStartup = async (checked: boolean) => {
    setAutoLaunchEnabled(checked);
    const res = await setAutoLaunch(checked);
    if (!res.ok) {
      setAutoLaunchEnabled(!checked);
      toast.error(res.error || t('AutoLaunchFailedToast'));
      return;
    }
    setAutoLaunchEnabled(res.enabled);
  };

  const handleFinish = () => {
    setLibrePassword('');
    setOnboardingCompleted(true);
    if (fromSettings) {
      sendRefreshPrimaryWindow();
      navigate('/settings/general', { replace: true });
    } else {
      navigate(useAuthStore.getState().token ? '/dashboard' : '/login', {
        replace: true,
      });
    }
  };

  const stepTitles = [
    t('OnbStepperLang'),
    t('OnbStepperAccount'),
    t('OnbStepperCloud'),
    t('OnbStepperDone'),
  ];

  return (
    <PublicLayout className="flex flex-col items-center justify-center py-8 px-4">
      <div className="w-full max-w-2xl rounded-2xl border border-border bg-card text-card-foreground shadow-lg p-6 md:p-8 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <img src={logo} width={42} alt="LibreLinkUpDesktop" />
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                LibreLinkUpDesktop
              </h1>
              <p className="text-xs text-muted-foreground">
                {t('OnbHeaderSubtitle')}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-muted-foreground">
            {step} / 4
          </span>
        </div>

        {/* Visual Progress Bar */}
        <div className="grid grid-cols-4 gap-2 text-xs">
          {stepTitles.map((label, idx) => {
            const num = idx + 1;
            const active = step === num;
            const done = step > num;
            return (
              <div key={label} className="space-y-1.5">
                <div
                  className={`h-1.5 rounded-full transition-all ${
                    done
                      ? 'bg-emerald-600'
                      : active
                        ? 'bg-primary'
                        : 'bg-muted'
                  }`}
                />
                <p
                  className={`truncate text-center ${
                    active
                      ? 'font-semibold text-foreground'
                      : done
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-muted-foreground'
                  }`}
                >
                  {label}
                </p>
              </div>
            );
          })}
        </div>

        {/* STEP 1: Welcome + Language + Unit */}
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold">{t('OnbStep1Title')}</h2>
              <p className="text-xs text-muted-foreground mt-1">
                {t('OnbStep1Desc')}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-medium text-foreground/80 mb-1.5">
                  {t('Language')}
                </p>
                <Select value={selectedLang} onValueChange={handleLanguageChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={t('SelectLanguage')} />
                  </SelectTrigger>
                  <SelectContent>
                    {languages.map((lang) => (
                      <SelectItem key={lang.value} value={lang.value}>
                        {t(lang.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <p className="text-xs font-medium text-foreground/80 mb-1.5">
                  {t('Unit')}
                </p>
                <Select value={selectedUnit} onValueChange={handleUnitChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={t('SelectUnit')} />
                  </SelectTrigger>
                  <SelectContent>
                    {resultUnits.map((u) => (
                      <SelectItem key={u.value} value={u.value}>
                        {t(u.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                <BellIcon className="h-4 w-4 text-primary" />
                <p className="font-semibold">{t('OnbFeature1Title')}</p>
                <p className="text-muted-foreground">{t('OnbFeature1Desc')}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                <FileTextIcon className="h-4 w-4 text-primary" />
                <p className="font-semibold">{t('OnbFeature2Title')}</p>
                <p className="text-muted-foreground">{t('OnbFeature2Desc')}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                <GlobeIcon className="h-4 w-4 text-primary" />
                <p className="font-semibold">{t('OnbFeature3Title')}</p>
                <p className="text-muted-foreground">{t('OnbFeature3Desc')}</p>
              </div>
            </div>

            <div className="flex justify-between items-center pt-2">
              {fromSettings ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => navigate('/settings/general')}
                >
                  {t('WizardCancel')}
                </Button>
              ) : (
                <div />
              )}
              <Button type="button" onClick={() => setStep(2)}>
                {t('WizardContinue')}
                <ArrowRightIcon className="ms-1.5 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: LibreLinkUp Account */}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold">{t('OnbStep2Title')}</h2>
              <p className="text-xs text-muted-foreground mt-1">
                {t('OnbStep2Desc')}
              </p>
            </div>

            {token && !forceRelogin ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircledIcon className="h-4 w-4" />
                  <span>{t('OnbAlreadyLoggedIn')}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => setStep(3)}>
                    {t('WizardContinue')}
                    <ArrowRightIcon className="ms-1.5 h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setForceRelogin(true)}
                  >
                    {t('OnbUseDifferentAccount')}
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleStep2Login} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-foreground/80 mb-1">
                      {t('Country')}
                    </p>
                    <Select value={libreRegion} onValueChange={setLibreRegion}>
                      <SelectTrigger>
                        <SelectValue placeholder={t('SelectCountry')} />
                      </SelectTrigger>
                      <SelectContent>
                        {countries.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            {t(c.label)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <p className="text-xs text-foreground/80 mb-1">
                      {t('Username')}
                    </p>
                    <Input
                      value={libreEmail}
                      onChange={(e) => setLibreEmail(e.target.value)}
                      placeholder={t('Username')}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs text-foreground/80 mb-1">
                    {t('Password')}
                  </p>
                  <div className="flex gap-2">
                    <Input
                      type={showPass ? 'text' : 'password'}
                      value={librePassword}
                      onChange={(e) => setLibrePassword(e.target.value)}
                      placeholder={t('Password')}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setShowPass((v) => !v)}
                    >
                      {showPass ? (
                        <EyeClosedIcon className="h-4 w-4" />
                      ) : (
                        <EyeOpenIcon className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() => setShowCredGuide((v) => !v)}
                  >
                    {t('getCredentialsTitle')}
                  </button>
                  {showCredGuide && (
                    <div className="mt-2 rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1">
                      <ol className="list-decimal ps-4 space-y-1">
                        <li>
                          <Trans i18nKey="getCredentialsStep1">
                            As sharing person, open your{' '}
                            <a
                              href={t('getCredentialsStep1Link')}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:text-blue-800"
                            >
                              Libre smartphone app
                            </a>
                            , go to <em>Connected Apps</em>, click on{' '}
                            <em>Manage</em> next to LibreLinkUp, click on{' '}
                            <em>Add connection</em> and input the details for
                            the account you wish to use with LibreLinkUpDesktop.
                          </Trans>
                        </li>
                        <li>{t('getCredentialsStep2')}</li>
                        <li>{t('getCredentialsStep3')}</li>
                      </ol>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(1)}
                  >
                    <ArrowLeftIcon className="me-1.5 h-4 w-4" />
                    {t('WizardBack')}
                  </Button>
                  <Button type="submit" disabled={isLoggingIn}>
                    {isLoggingIn ? t('OnbLoggingIn') : t('OnbLoginAndContinue')}
                  </Button>
                </div>
              </form>
            )}

            {token && !forceRelogin && (
              <div className="flex justify-start pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(1)}
                >
                  <ArrowLeftIcon className="me-1.5 h-4 w-4" />
                  {t('WizardBack')}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: 24/7 Cloud Choice */}
        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold">{t('OnbStep3Title')}</h2>
              <p className="text-xs text-muted-foreground mt-1">
                {t('OnbStep3Desc')}
              </p>
            </div>

            {/* Always inform clearly about local-only limitation */}
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <ExclamationTriangleIcon className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{t('LocalOnlyWarningTitle')}</p>
                <p className="mt-0.5 opacity-90">{t('LocalOnlyWarningDesc')}</p>
              </div>
            </div>

            {cloudChoice === 'none' && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setCloudChoice('wizard')}
                  className="w-full text-start rounded-lg border-2 border-primary/60 bg-primary/5 hover:bg-primary/10 p-4 transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold flex items-center gap-2">
                      <RocketIcon className="h-4 w-4 text-primary" />
                      {t('OnbCloudYesWizardTitle')}
                    </span>
                    <span className="text-[11px] rounded-full bg-primary text-primary-foreground px-2 py-0.5">
                      {t('RecommendedBadge')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('OnbCloudYesWizardDesc')}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setCloudChoice('manual')}
                  className="w-full text-start rounded-lg border border-border hover:bg-muted/40 p-3.5 transition-all"
                >
                  <p className="text-sm font-medium flex items-center gap-2">
                    <LockClosedIcon className="h-4 w-4 text-muted-foreground" />
                    {t('OnbCloudExistingTitle')}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('OnbCloudExistingDesc')}
                  </p>
                </button>

                <div className="flex items-center justify-between pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(2)}
                  >
                    <ArrowLeftIcon className="me-1.5 h-4 w-4" />
                    {t('WizardBack')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setStep(4)}
                  >
                    {t('OnbCloudSkipBtn')}
                  </Button>
                </div>
              </div>
            )}

            {cloudChoice === 'wizard' && (
              <div className="space-y-3">
                <CloudflareWizard
                  compact
                  initialLibreEmail={libreEmail}
                  initialLibrePassword={librePassword}
                  initialLibreRegion={libreRegion}
                  onSkip={() => setCloudChoice('none')}
                />
                <div className="flex items-center justify-between pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCloudChoice('none')}
                  >
                    {t('WizardBack')}
                  </Button>
                  {cloudWorkerUrl.trim() && (
                    <Button type="button" onClick={() => setStep(4)}>
                      {t('WizardContinue')}
                      <ArrowRightIcon className="ms-1.5 h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            )}

            {cloudChoice === 'manual' && (
              <div className="rounded-lg border border-border p-4 space-y-3">
                <div>
                  <p className="text-xs text-foreground/70 mb-1">
                    {t('CloudWorkerUrlLabel')}
                  </p>
                  <Input
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    placeholder="https://librelinkup-cloud-tracker.your-subdomain.workers.dev"
                  />
                </div>
                <div>
                  <p className="text-xs text-foreground/70 mb-1">
                    {t('CloudApiSecretLabel')}
                  </p>
                  <Input
                    type="password"
                    value={manualSecret}
                    onChange={(e) => setManualSecret(e.target.value)}
                    placeholder={t('CloudApiSecretPlaceholder')}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCloudChoice('wizard')}
                    >
                      {t('CloudWizardTabBtn')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setStep(4)}
                    >
                      {t('OnbCloudSkipBtn')}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    onClick={handleManualConnect}
                    disabled={isTestingManual}
                  >
                    {isTestingManual ? t('SyncingBtn') : t('OnbConnectCloudBtn')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4: Final Preferences & Ready */}
        {step === 4 && (
          <div className="space-y-5">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
              <CheckCircledIcon className="h-5 w-5" />
              <h2 className="text-base font-semibold">{t('OnbStep4Title')}</h2>
            </div>

            <div className="rounded-lg border border-border p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t('Language')} / {t('Unit')}</span>
                <span className="font-medium">
                  {selectedLang.toUpperCase()} • {selectedUnit}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t('Account')}</span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  {token ? t('CloudStatusConnected') : t('OnbSkippedAccount')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t('Cloud247')}</span>
                <span
                  className={`font-medium ${
                    cloudWorkerUrl.trim()
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {cloudWorkerUrl.trim()
                    ? t('CloudStatusConnected')
                    : t('OnbLocalOnlyLabel')}
                </span>
              </div>
              <div className="pt-2 border-t border-border text-muted-foreground">
                {t('OnbCriticalSoundNote', {
                  uLow: urgentLowThreshold,
                  uHigh: urgentHighThreshold,
                })}
              </div>
            </div>

            <div className="rounded-lg border border-border p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">{t('LaunchAtStartup')}</p>
                <p className="text-xs text-muted-foreground">
                  {autoLaunchSupported
                    ? t('LaunchAtStartupDesc')
                    : t('LaunchAtStartupUnsupported')}
                </p>
              </div>
              <ToggleSwitch
                checked={autoLaunchEnabled}
                onChange={handleToggleStartup}
                disabled={!autoLaunchSupported}
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep(3)}
              >
                <ArrowLeftIcon className="me-1.5 h-4 w-4" />
                {t('WizardBack')}
              </Button>
              <Button type="button" onClick={handleFinish}>
                {fromSettings ? t('OnbBackToAppBtn') : t('OnbStartAppBtn')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
