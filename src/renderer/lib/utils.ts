import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { useAuthStore } from '../stores/auth'
import sha256 from 'crypto-js/sha256';
import Hex from 'crypto-js/enc-hex';
import { getCGMData } from '@/lib/linkup';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export async function openNewWindow(path: string, width: number, height: number) {
 await window.electron.ipcRenderer.sendMessage('open-new-window', path, width, height)
}

export async function setWindowMode(mode: string) {
  await window.electron.ipcRenderer.sendMessage('set-window-mode', mode)
}

export async function getWindowMode(): Promise<'overlay' | 'overlayTransparent'> {
  const mode = await window.electron.ipcRenderer.invoke('get-window-mode')
  return mode === 'overlayTransparent' ? 'overlayTransparent' : 'overlay'
}

export async function getAlwaysOnTop(): Promise<boolean> {
  if (window.electron?.ipcRenderer) {
    return Boolean(await window.electron.ipcRenderer.invoke('get-always-on-top'))
  }
  return true
}

export async function setAlwaysOnTop(flag: boolean): Promise<{ ok: boolean; alwaysOnTop: boolean }> {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('set-always-on-top', flag)
  }
  return { ok: false, alwaysOnTop: flag }
}

export async function getSkipTaskbar(): Promise<boolean> {
  if (window.electron?.ipcRenderer) {
    return Boolean(await window.electron.ipcRenderer.invoke('get-skip-taskbar'))
  }
  return true
}

export async function setSkipTaskbar(flag: boolean): Promise<{ ok: boolean; skipTaskbar: boolean }> {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('set-skip-taskbar', flag)
  }
  return { ok: false, skipTaskbar: flag }
}

export function setWindowPresentation(kind: 'auth' | 'dashboard') {
  if (window.electron?.ipcRenderer) {
    window.electron.ipcRenderer.sendMessage('set-window-presentation', kind)
  }
}

export function minimizeCurrentWindow() {
  if (window.electron?.ipcRenderer) {
    window.electron.ipcRenderer.sendMessage('window-minimize')
  }
}

export function closeCurrentWindow() {
  if (window.electron?.ipcRenderer) {
    window.electron.ipcRenderer.sendMessage('window-close')
  }
}

export async function setLocalStorageWindowMode(mode: string) {
  const safeMode = mode === 'overlayTransparent' ? 'overlayTransparent' : 'overlay';
  if (localStorage.getItem('windowMode') !== safeMode) {
    localStorage.setItem('windowMode', safeMode);
  }
}

export async function getLocalStorageWindowMode(): Promise<'overlay' | 'overlayTransparent'> {
  const saved = localStorage.getItem('windowMode');
  return saved === 'overlayTransparent' ? 'overlayTransparent' : 'overlay';
}

export async function setRedirectTo (path: string) {
  await localStorage.setItem('redirectTo', path)
}

export async function getRedirectTo () {
  return localStorage.getItem('redirectTo')
}

export async function clearRedirectTo () {
  await localStorage.removeItem('redirectTo')
}

export function sendLogout() {
  window.electron?.ipcRenderer?.sendMessage('destroy-tray');
  window.electron.ipcRenderer.sendMessage('logout');
}

export function sendRefreshAllWindows() {
  window.electron.ipcRenderer.sendMessage('refresh-all')
}

export function sendRefreshPrimaryWindow() {
  window.electron.ipcRenderer.sendMessage('refresh-primary')
}

export function triggerWarningAlert(alertOptions: any){
  window.electron.ipcRenderer.sendMessage('trigger-warning-alerts', alertOptions)
}

export async function getAlertSoundFile() {
  return await window.electron.ipcRenderer.invoke('get-alert-sound-file')
}

export async function uploadCustomAlertSoundFile(fileData: Array<number>) {
  return await window.electron.ipcRenderer.invoke(
    'upload-custom-alert-sound',
    fileData,
  );
}

export function getUserValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const { resultUnit } = useAuthStore.getState()

  if (resultUnit === 'mmol/L') {
    const convertedValue = value / 18.0182
    return parseFloat(convertedValue.toFixed(1))
  }

  return Math.round(value)
}

export function getUserUnit(): string {
  const { resultUnit } = useAuthStore.getState()

  return resultUnit
}

export function hash256(input: string): string {
  return sha256(input).toString(Hex);
}

export async function getGlucoseValueForTray(token: string, country: string, accountId: string): Promise<number> {
  try {
    const data = await getCGMData({
      token,
      country,
      accountId,
    });

     if (data?.glucoseMeasurement?.ValueInMgPerDl) {
       const value = getUserValue(data.glucoseMeasurement.ValueInMgPerDl);
       return Math.round(value);
     }

    return 0;
  } catch (error) {
    console.error('Error getting glucose data for tray:', error);
    return 0;
  }
}

export function updateTrayNumber(
  number: number,
  targetLow?: number,
  targetHigh?: number,
  trendArrow?: number,
  urgentHigh?: number,
  urgentLow?: number,
) {
  const trayVisible = localStorage.getItem('trayVisible') !== '0';
  if (!trayVisible) return;

  const { resultUnit } = useAuthStore.getState();
  if (window.electron?.ipcRenderer) {
    window.electron.ipcRenderer.sendMessage(
      'update-tray-number',
      number,
      resultUnit,
      targetLow,
      targetHigh,
      trendArrow,
      urgentHigh,
      urgentLow,
    );
  }
}

export function updateTrayStatus(statusLabel: string) {
  const trayVisible = localStorage.getItem('trayVisible') !== '0';
  if (!trayVisible) return;
  if (window.electron?.ipcRenderer) {
    window.electron.ipcRenderer.sendMessage('update-tray-status', statusLabel);
  }
}


export const getTrayVisibility = (): boolean => {
  const trayVisible = localStorage.getItem('trayVisible');
  return trayVisible !== '0';
};

export const setTrayVisibility = async (visible: boolean) => {
  const nextVal = visible ? '1' : '0';
  if (localStorage.getItem('trayVisible') !== nextVal) {
    localStorage.setItem('trayVisible', nextVal);
  }

  if (visible) {
    await window.electron.ipcRenderer.sendMessage('create-tray');
  } else {
    await window.electron.ipcRenderer.sendMessage('destroy-tray');
  }
};

export async function saveGlucoseReadings(readings: any[]) {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('save-glucose-readings', readings);
  }
  return { totalCount: 0, oldestMs: null, newestMs: null };
}

export async function loadGlucoseReadings() {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('load-glucose-readings');
  }
  return { readings: [], totalCount: 0, oldestMs: null, newestMs: null };
}

export async function generateDoctorPdf(
  html: string,
  defaultFileName: string,
  dialogTitle?: string,
  pdfFilterName?: string,
) {
  return await window.electron.ipcRenderer.invoke('generate-doctor-pdf', {
    html,
    defaultFileName,
    dialogTitle,
    pdfFilterName,
  });
}

export async function getAutoLaunch(): Promise<{
  supported: boolean;
  enabled: boolean;
  isPackaged?: boolean;
}> {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('get-auto-launch');
  }
  return { supported: false, enabled: false };
}

export async function setAutoLaunch(enabled: boolean): Promise<{
  ok: boolean;
  supported: boolean;
  enabled: boolean;
  error?: string;
}> {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('set-auto-launch', enabled);
  }
  return { ok: false, supported: false, enabled: false };
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (window.electron?.ipcRenderer) {
    return await window.electron.ipcRenderer.invoke('open-external-url', url);
  }
  return false;
}

export async function verifyCloudflareToken(apiToken: string): Promise<{
  ok: boolean;
  accounts?: Array<{ id: string; name: string; subdomain: string | null }>;
  error?: string;
}> {
  return await window.electron.ipcRenderer.invoke('cloudflare-verify-token', {
    apiToken,
  });
}

export async function deployCloudflareWorker(payload: {
  apiToken: string;
  accountId: string;
  subdomain?: string;
  scriptName?: string;
  libreEmail: string;
  librePassword: string;
  libreRegion?: string;
  reportSecret: string;
  patientName?: string;
  lang?: string;
  unit?: string;
  timeZone?: string;
  thresholds?: {
    urgentLow: number;
    targetLow: number;
    targetHigh: number;
    urgentHigh: number;
  };
}): Promise<{
  ok: boolean;
  workerUrl?: string;
  subdomain?: string;
  databaseId?: string;
  syncedCount?: number;
  syncWarning?: string | null;
  stepId?: string;
  error?: string;
}> {
  return await window.electron.ipcRenderer.invoke(
    'cloudflare-deploy-worker',
    payload,
  );
}

export function onCloudflareDeployProgress(
  callback: (data: {
    stepId: string;
    status: 'running' | 'done' | 'error';
    detail?: string;
  }) => void,
): () => void {
  if (window.electron?.ipcRenderer) {
    return window.electron.ipcRenderer.on(
      'cloudflare-deploy-progress',
      (...args: unknown[]) => {
        const data = args[0] as
          | {
              stepId: string;
              status: 'running' | 'done' | 'error';
              detail?: string;
            }
          | undefined;
        if (data && typeof data.stepId === 'string') {
          callback(data);
        }
      },
    );
  }
  return () => {};
}

export function parseCloudWorkerUrl(
  rawUrl: string,
): { origin: string; embeddedKey: string | null } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    const embeddedKey = parsed.searchParams.get('key')?.trim() || null;
    return { origin: parsed.origin, embeddedKey };
  } catch {
    return null;
  }
}
