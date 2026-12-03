import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { countries } from '@/config/app';
import { useAuthStore } from '@/stores/auth';
import { getEffectiveThresholds, useAlertStore } from '@/stores/alertStore';
import { useReportStore } from '@/stores/reportStore';
import { detectSystemTimeZone, normalizeUnit } from '@/lib/reportGenerator';
import { getReportStrings } from '@/lib/reportI18n';
import {
  deployCloudflareWorker,
  onCloudflareDeployProgress,
  openExternalUrl,
  verifyCloudflareToken,
} from '@/lib/utils';
import {
  CheckCircledIcon,
  CopyIcon,
  CrossCircledIcon,
  ExclamationTriangleIcon,
  ExternalLinkIcon,
  EyeClosedIcon,
  EyeOpenIcon,
  ReloadIcon,
  RocketIcon,
} from '@radix-ui/react-icons';
import { toast } from 'sonner';

type CfAccount = {
  id: string;
  name: string;
  subdomain: string | null;
};

type DeployStepId =
  | 'subdomain'
  | 'd1'
  | 'schema'
  | 'worker'
  | 'triggers'
  | 'verify';

type StepState = 'pending' | 'running' | 'done' | 'error';

const STEP_IDS: DeployStepId[] = [
  'subdomain',
  'd1',
  'schema',
  'worker',
  'triggers',
  'verify',
];

function generateRandomSecret(length = 24): string {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function suggestSubdomain(): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 6);
  return `libre-cgm-${rand || 'tracker'}`;
}

export interface CloudflareWizardProps {
  initialLibreEmail?: string;
  initialLibrePassword?: string;
  initialLibreRegion?: string;
  compact?: boolean;
  onSuccess?: (result: { workerUrl: string; reportSecret: string }) => void;
  onSkip?: () => void;
}

export function CloudflareWizard({
  initialLibreEmail = '',
  initialLibrePassword = '',
  initialLibreRegion,
  compact = false,
  onSuccess,
  onSkip,
}: CloudflareWizardProps) {
  const { t, i18n } = useTranslation();
  const authCountry = useAuthStore((s) => s.country);
  const authLang = useAuthStore((s) => s.language);
  const resultUnit = useAuthStore((s) => s.resultUnit);
  const alertStore = useAlertStore();
  const { patientName, setCloudWorkerUrl, setCloudApiSecret } = useReportStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [apiToken, setApiToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [accounts, setAccounts] = useState<CfAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [subdomain, setSubdomain] = useState(() => suggestSubdomain());

  const [libreEmail, setLibreEmail] = useState(initialLibreEmail);
  const [librePassword, setLibrePassword] = useState(initialLibrePassword);
  const [showLibrePass, setShowLibrePass] = useState(false);
  const [libreRegion, setLibreRegion] = useState(
    initialLibreRegion ||
      (countries.some((c) => c.value === authCountry) ? authCountry! : 'global'),
  );
  const [reportSecret, setReportSecret] = useState(() => generateRandomSecret());
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [scriptName, setScriptName] = useState('librelinkup-cloud-tracker');

  const [stepStatuses, setStepStatuses] = useState<Record<DeployStepId, StepState>>({
    subdomain: 'pending',
    d1: 'pending',
    schema: 'pending',
    worker: 'pending',
    triggers: 'pending',
    verify: 'pending',
  });
  const [stepDetails, setStepDetails] = useState<Partial<Record<DeployStepId, string>>>({});
  const [deployError, setDeployError] = useState<string | null>(null);
  const [isDeploying, setIsDeploying] = useState(false);

  const [deployedUrl, setDeployedUrl] = useState('');
  const [deployedSecret, setDeployedSecret] = useState('');
  const [syncedCount, setSyncedCount] = useState(0);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  useEffect(() => {
    if (initialLibreEmail && !libreEmail) setLibreEmail(initialLibreEmail);
  }, [initialLibreEmail]);

  useEffect(() => {
    if (initialLibrePassword && !librePassword) {
      setLibrePassword(initialLibrePassword);
    }
  }, [initialLibrePassword]);

  useEffect(() => {
    const unsub = onCloudflareDeployProgress(({ stepId, status, detail }) => {
      if (STEP_IDS.includes(stepId as DeployStepId)) {
        const key = stepId as DeployStepId;
        setStepStatuses((prev) => ({ ...prev, [key]: status }));
        if (detail) {
          setStepDetails((prev) => ({ ...prev, [key]: detail }));
        }
      }
    });
    return () => unsub();
  }, []);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || null;
  const accountHasSubdomain = Boolean(selectedAccount?.subdomain);

  const reportStrings = getReportStrings(authLang || i18n.language || 'en');
  const liveReportLink =
    deployedUrl && deployedSecret
      ? `${deployedUrl}/?key=${encodeURIComponent(deployedSecret)}&lang=${reportStrings.langCode}`
      : '';

  const handleVerifyToken = async () => {
    const cleaned = apiToken.trim();
    if (!cleaned) {
      toast.error(t('CfWizTokenRequired'));
      return;
    }
    setIsVerifying(true);
    try {
      const res = await verifyCloudflareToken(cleaned);
      if (!res.ok || !res.accounts || res.accounts.length === 0) {
        toast.error(res.error || t('CfWizTokenVerifyFailed'));
        return;
      }
      setAccounts(res.accounts);
      const first = res.accounts[0];
      setSelectedAccountId(first.id);
      if (first.subdomain) {
        setSubdomain(first.subdomain);
      }
      toast.success(t('CfWizTokenVerified', { name: first.name }));
      setStep(2);
    } catch (err: any) {
      toast.error(err?.message || t('CfWizTokenVerifyFailed'));
    } finally {
      setIsVerifying(false);
    }
  };

  const handleStartDeploy = async () => {
    if (!selectedAccountId) {
      toast.error(t('CfWizTokenRequired'));
      setStep(1);
      return;
    }
    if (!accountHasSubdomain && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(subdomain.trim().toLowerCase())) {
      toast.error(t('CfWizInvalidSubdomain'));
      return;
    }
    if (!libreEmail.trim() || !librePassword) {
      toast.error(t('CfWizLibreCredsRequired'));
      return;
    }
    if (reportSecret.trim().length < 8) {
      toast.error(t('CfWizSecretMinLength'));
      return;
    }

    setStepStatuses({
      subdomain: 'pending',
      d1: 'pending',
      schema: 'pending',
      worker: 'pending',
      triggers: 'pending',
      verify: 'pending',
    });
    setStepDetails({});
    setDeployError(null);
    setSyncWarning(null);
    setStep(3);
    setIsDeploying(true);

    try {
      const effective = getEffectiveThresholds(alertStore);
      const res = await deployCloudflareWorker({
        apiToken: apiToken.trim(),
        accountId: selectedAccountId,
        subdomain: accountHasSubdomain
          ? selectedAccount?.subdomain || undefined
          : subdomain.trim().toLowerCase(),
        scriptName: scriptName.trim().toLowerCase() || 'librelinkup-cloud-tracker',
        libreEmail: libreEmail.trim(),
        librePassword,
        libreRegion,
        reportSecret: reportSecret.trim(),
        patientName: patientName.trim() || undefined,
        lang: reportStrings.langCode,
        unit: normalizeUnit(resultUnit),
        timeZone: detectSystemTimeZone(),
        thresholds: {
          urgentLow: effective.urgentLow,
          targetLow: effective.low,
          targetHigh: effective.high,
          urgentHigh: effective.urgentHigh,
        },
      });

      if (!res.ok || !res.workerUrl) {
        setDeployError(res.error || t('CfWizDeployFailed'));
        return;
      }

      const cleanSecret = reportSecret.trim();
      setCloudWorkerUrl(res.workerUrl);
      setCloudApiSecret(cleanSecret);
      setDeployedUrl(res.workerUrl);
      setDeployedSecret(cleanSecret);
      setSyncedCount(res.syncedCount ?? 0);
      setSyncWarning(res.syncWarning ?? null);

      // Zero sensitive credentials from memory once deployed
      setApiToken('');
      setLibrePassword('');
      setStep(4);
      toast.success(t('CfWizDeploySuccessTitle'));
      onSuccess?.({ workerUrl: res.workerUrl, reportSecret: cleanSecret });
    } catch (err: any) {
      setDeployError(err?.message || t('CfWizDeployFailed'));
    } finally {
      setIsDeploying(false);
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('CfWizCopied'));
    } catch {
      // Fallback ignored
    }
  };

  const stepLabel = (id: DeployStepId) => {
    switch (id) {
      case 'subdomain':
        return t('CfWizProgressSubdomain');
      case 'd1':
        return t('CfWizProgressD1');
      case 'schema':
        return t('CfWizProgressSchema');
      case 'worker':
        return t('CfWizProgressWorker');
      case 'triggers':
        return t('CfWizProgressTriggers');
      case 'verify':
        return t('CfWizProgressVerify');
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Step indicator */}
      <div className="flex items-center gap-2 text-xs">
        {[1, 2, 3, 4].map((num) => {
          const active = step === num;
          const completed = step > num;
          return (
            <div key={num} className="flex items-center gap-1.5 flex-1">
              <div
                className={`h-6 w-6 rounded-full flex items-center justify-center font-semibold shrink-0 border ${
                  completed
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : active
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                {completed ? '✓' : num}
              </div>
              <span
                className={`truncate ${
                  active ? 'font-semibold text-foreground' : 'text-muted-foreground'
                }`}
              >
                {num === 1
                  ? t('CfWizStep1Short')
                  : num === 2
                    ? t('CfWizStep2Short')
                    : num === 3
                      ? t('CfWizStep3Short')
                      : t('CfWizStep4Short')}
              </span>
            </div>
          );
        })}
      </div>

      {/* STEP 1: API Token */}
      {step === 1 && (
        <div className="rounded-lg border border-border p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <RocketIcon className="h-4 w-4 text-primary" />
              {t('CfWizStep1Title')}
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              {t('CfWizStep1Intro')}
            </p>
          </div>

          <div className="rounded-md bg-muted/40 border border-border p-3 space-y-2 text-xs">
            <p className="font-medium text-foreground">{t('CfWizHowToGetToken')}</p>
            <ol className="list-decimal ps-4 space-y-1 text-muted-foreground">
              <li>{t('CfWizTokenGuide1')}</li>
              <li>{t('CfWizTokenGuide2')}</li>
              <li>
                {t('CfWizTokenGuide3')}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <code className="px-1.5 py-0.5 rounded bg-background border border-border text-[11px]">
                    Account → Account Settings → Read
                  </code>
                  <code className="px-1.5 py-0.5 rounded bg-background border border-border text-[11px]">
                    Account → Workers Scripts → Edit
                  </code>
                  <code className="px-1.5 py-0.5 rounded bg-background border border-border text-[11px]">
                    Account → D1 → Edit
                  </code>
                </div>
              </li>
              <li>{t('CfWizTokenGuide4')}</li>
            </ol>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openExternalUrl('https://dash.cloudflare.com/sign-up')}
              >
                {t('CfWizOpenSignUp')}
                <ExternalLinkIcon className="ms-1.5 h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  openExternalUrl('https://dash.cloudflare.com/profile/api-tokens')
                }
              >
                {t('CfWizOpenApiTokens')}
                <ExternalLinkIcon className="ms-1.5 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground/80">
              {t('CfWizTokenInputLabel')}
            </p>
            <div className="flex gap-2">
              <Input
                type={showToken ? 'text' : 'password'}
                placeholder={t('CfWizTokenInputPlaceholder')}
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setShowToken((v) => !v)}
                aria-label="Toggle token visibility"
              >
                {showToken ? (
                  <EyeClosedIcon className="h-4 w-4" />
                ) : (
                  <EyeOpenIcon className="h-4 w-4" />
                )}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('CfWizTokenSecurityNote')}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {onSkip ? (
              <Button type="button" variant="ghost" onClick={onSkip}>
                {t('WizardSkipForNow')}
              </Button>
            ) : (
              <div />
            )}
            <Button
              type="button"
              onClick={handleVerifyToken}
              disabled={isVerifying || !apiToken.trim()}
            >
              {isVerifying ? t('CfWizVerifying') : t('CfWizVerifyAndContinue')}
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Account & LibreLinkUp Config */}
      {step === 2 && (
        <div className="rounded-lg border border-border p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">{t('CfWizStep2Title')}</h3>
            <p className="text-xs text-muted-foreground mt-1">
              {t('CfWizStep2Intro')}
            </p>
          </div>

          {accounts.length > 1 && (
            <div>
              <p className="text-xs text-foreground/70 mb-1">
                {t('CfWizAccountLabel')}
              </p>
              <Select
                value={selectedAccountId}
                onValueChange={(val) => {
                  setSelectedAccountId(val);
                  const found = accounts.find((a) => a.id === val);
                  if (found?.subdomain) setSubdomain(found.subdomain);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {accountHasSubdomain ? (
            <div className="rounded bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {t('CfWizSubdomainExisting', {
                subdomain: `${selectedAccount?.subdomain}.workers.dev`,
              })}
            </div>
          ) : (
            <div>
              <p className="text-xs text-foreground/70 mb-1">
                {t('CfWizSubdomainNewLabel')}
              </p>
              <div className="flex items-center gap-2">
                <Input
                  value={subdomain}
                  onChange={(e) =>
                    setSubdomain(
                      e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                    )
                  }
                  placeholder="libre-cgm-tracker"
                />
                <span className="text-xs text-muted-foreground shrink-0">
                  .workers.dev
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {t('CfWizSubdomainHint')}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-foreground/70 mb-1">
                {t('Username')}
              </p>
              <Input
                value={libreEmail}
                onChange={(e) => setLibreEmail(e.target.value)}
                placeholder="email@example.com"
              />
            </div>
            <div>
              <p className="text-xs text-foreground/70 mb-1">
                {t('Password')}
              </p>
              <div className="flex gap-1.5">
                <Input
                  type={showLibrePass ? 'text' : 'password'}
                  value={librePassword}
                  onChange={(e) => setLibrePassword(e.target.value)}
                  placeholder="••••••••"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => setShowLibrePass((v) => !v)}
                  aria-label="Toggle password visibility"
                >
                  {showLibrePass ? (
                    <EyeClosedIcon className="h-4 w-4" />
                  ) : (
                    <EyeOpenIcon className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-foreground/70 mb-1">
                {t('Country')}
              </p>
              <Select value={libreRegion} onValueChange={setLibreRegion}>
                <SelectTrigger>
                  <SelectValue />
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
              <p className="text-xs text-foreground/70 mb-1">
                {t('CloudApiSecretLabel')}
              </p>
              <div className="flex gap-1.5">
                <Input
                  value={reportSecret}
                  onChange={(e) => setReportSecret(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title={t('CfWizRegenerateSecret')}
                  onClick={() => setReportSecret(generateRandomSecret())}
                >
                  <ReloadIcon className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title={t('CfWizCopyBtn')}
                  onClick={() => copyText(reportSecret)}
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {t('CfWizSecretHint')}
              </p>
            </div>
          </div>

          <div>
            <button
              type="button"
              className="text-[11px] text-muted-foreground underline hover:text-foreground"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              {t('CfWizAdvancedToggle')}
            </button>
            {showAdvanced && (
              <div className="mt-2">
                <p className="text-xs text-foreground/70 mb-1">
                  {t('CfWizWorkerNameLabel')}
                </p>
                <Input
                  value={scriptName}
                  onChange={(e) =>
                    setScriptName(
                      e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                    )
                  }
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <Button type="button" variant="outline" onClick={() => setStep(1)}>
              {t('WizardBack')}
            </Button>
            <Button type="button" onClick={handleStartDeploy}>
              <RocketIcon className="me-2 h-4 w-4" />
              {t('CfWizDeployBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Automated Live Deploy Progress */}
      {step === 3 && (
        <div className="rounded-lg border border-border p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">{t('CfWizStep3Title')}</h3>
            <p className="text-xs text-muted-foreground mt-1">
              {t('CfWizStep3Intro')}
            </p>
          </div>

          <div className="space-y-2">
            {STEP_IDS.map((id) => {
              const st = stepStatuses[id];
              const detail = stepDetails[id];
              return (
                <div
                  key={id}
                  className="flex items-center justify-between rounded-md border border-border/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    {st === 'done' && (
                      <CheckCircledIcon className="h-4 w-4 text-emerald-600 shrink-0" />
                    )}
                    {st === 'running' && (
                      <ReloadIcon className="h-4 w-4 text-primary animate-spin shrink-0" />
                    )}
                    {st === 'error' && (
                      <CrossCircledIcon className="h-4 w-4 text-destructive shrink-0" />
                    )}
                    {st === 'pending' && (
                      <span className="h-4 w-4 rounded-full border border-muted-foreground/40 inline-block shrink-0" />
                    )}
                    <span
                      className={
                        st === 'running'
                          ? 'font-semibold text-foreground'
                          : st === 'done'
                            ? 'text-foreground'
                            : 'text-muted-foreground'
                      }
                    >
                      {stepLabel(id)}
                    </span>
                  </div>
                  {detail && st !== 'error' && (
                    <span className="text-[11px] text-muted-foreground truncate max-w-[190px]">
                      {detail}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {deployError && (
            <div className="rounded-md bg-destructive/10 border border-destructive/30 p-3 text-xs text-destructive space-y-2">
              <div className="flex items-start gap-2">
                <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{deployError}</span>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setStep(2)}
                >
                  {t('CfWizBackAndEdit')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleStartDeploy}
                  disabled={isDeploying}
                >
                  {t('CfWizRetry')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: Success */}
      {step === 4 && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircledIcon className="h-5 w-5 shrink-0" />
            <h3 className="text-sm font-semibold">{t('CfWizDeploySuccessTitle')}</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('CfWizDeploySuccessDesc', { count: syncedCount })}
          </p>

          {syncWarning && (
            <div className="rounded bg-amber-500/10 border border-amber-500/30 p-2.5 text-xs text-amber-700 dark:text-amber-300">
              {syncWarning}
            </div>
          )}

          <div className="space-y-1">
            <p className="text-[11px] text-muted-foreground">
              {t('CfWizLiveReportLinkLabel')}
            </p>
            <div className="flex gap-1.5">
              <Input readOnly value={liveReportLink} className="text-xs" />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => copyText(liveReportLink)}
                title={t('CfWizCopyBtn')}
              >
                <CopyIcon className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              onClick={() => openExternalUrl(liveReportLink)}
            >
              {t('OpenLiveCloudReportBtn')}
              <ExternalLinkIcon className="ms-1.5 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
