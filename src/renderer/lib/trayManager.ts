import { Tray, Menu, nativeImage, BrowserWindow, app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

const MAX_DISPLAY_NUMBER = 999;
const MIN_DISPLAY_NUMBER = 0;

interface TrayManagerState {
  tray: Tray | null;
  currentNumber: number;
  previousNumber: number;
  displayValue: string;
  statusText: string | null;
  mainWindow: BrowserWindow | null;
  currentUnit: string;
  urgentLow: number | null;
  targetLow: number;
  targetHigh: number;
  urgentHigh: number | null;
  isCreated: boolean;
  trendArrow: number;
}

const TREND_GLYPHS: Record<number, string> = {
  1: '↓',
  2: '↘',
  3: '→',
  4: '↗',
  5: '↑',
};

// Matches Abbott LibreLinkUp API & trend-arrow.tsx: 1=Down, 2=DownRight, 3=Flat, 4=UpRight, 5=Up
export const TREND_ARROW_MAP: Record<number, string> = {
  1: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7.5 2C7.77614 2 8 2.22386 8 2.5L8 11.2929L11.1464 8.14645C11.3417 7.95118 11.6583 7.95118 11.8536 8.14645C12.0488 8.34171 12.0488 8.65829 11.8536 8.85355L7.85355 12.8536C7.75979 12.9473 7.63261 13 7.5 13C7.36739 13 7.24021 12.9473 7.14645 12.8536L3.14645 8.85355C2.95118 8.65829 2.95118 8.34171 3.14645 8.14645C3.34171 7.95118 3.65829 7.95118 3.85355 8.14645L7 11.2929L7 2.5C7 2.22386 7.22386 2 7.5 2Z" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"></path></svg>`,
  2: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.64645 3.64644C3.45118 3.8417 3.45118 4.15828 3.64645 4.35354L10.2929 11L6 11C5.72386 11 5.5 11.2239 5.5 11.5C5.5 11.7761 5.72386 12 6 12L11.5 12C11.6326 12 11.7598 11.9473 11.8536 11.8536C11.9473 11.7598 12 11.6326 12 11.5L12 5.99999C12 5.72385 11.7761 5.49999 11.5 5.49999C11.2239 5.49999 11 5.72385 11 5.99999V10.2929L4.35355 3.64643C4.15829 3.45117 3.84171 3.45117 3.64645 3.64644Z" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"></path></svg>`,
  3: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.14645 3.14645C8.34171 2.95118 8.65829 2.95118 8.85355 3.14645L12.8536 7.14645C13.0488 7.34171 13.0488 7.65829 12.8536 7.85355L8.85355 11.8536C8.65829 12.0488 8.34171 12.0488 8.14645 11.8536C7.95118 11.6583 7.95118 11.3417 8.14645 11.1464L11.2929 8H2.5C2.22386 8 2 7.77614 2 7.5C2 7.22386 2.22386 7 2.5 7H11.2929L8.14645 3.85355C7.95118 3.65829 7.95118 3.34171 8.14645 3.14645Z" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"></path></svg>`,
  4: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.64645 3.64644C3.45118 3.8417 3.45118 4.15828 3.64645 4.35354L10.2929 11L6 11C5.72386 11 5.5 11.2239 5.5 11.5C5.5 11.7761 5.72386 12 6 12L11.5 12C11.6326 12 11.7598 11.9473 11.8536 11.8536C11.9473 11.7598 12 11.6326 12 11.5L12 5.99999C12 5.72385 11.7761 5.49999 11.5 5.49999C11.2239 5.49999 11 5.72385 11 5.99999V10.2929L4.35355 3.64643C4.15829 3.45117 3.84171 3.45117 3.64645 3.64644Z" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" transform="scale(1,-1) translate(0,-15)"></path></svg>`,
  5: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7.14645 2.14645C7.34171 1.95118 7.65829 1.95118 7.85355 2.14645L11.8536 6.14645C12.0488 6.34171 12.0488 6.65829 11.8536 6.85355C11.6583 7.04882 11.3417 7.04882 11.1464 6.85355L8 3.70711L8 12.5C8 12.7761 7.77614 13 7.5 13C7.22386 13 7 12.7761 7 12.5L7 3.70711L3.85355 6.85355C3.65829 7.04882 3.34171 7.04882 3.14645 6.85355C2.95118 6.65829 2.95118 6.34171 3.14645 6.14645L7.14645 2.14645Z" fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"></path></svg>`,
};

// Lightweight Tray Manager — zero extra hidden Chromium BrowserWindow (~30 MB RAM saved),
// single cached NativeImage icon (zero per-minute disk I/O), and deduplicated menu/tooltip updates.
class TrayManager {
  private state: TrayManagerState = {
    tray: null,
    currentNumber: 0,
    previousNumber: 0,
    displayValue: '--',
    statusText: null,
    mainWindow: null,
    currentUnit: '',
    urgentLow: null,
    targetLow: 70,
    targetHigh: 180,
    urgentHigh: null,
    isCreated: false,
    trendArrow: 3,
  };

  private cachedIcon: Electron.NativeImage | null = null;
  private lastMenuSignature = '';

  public updateTargets(targetLow: number, targetHigh: number): void {
    this.state.targetLow = targetLow;
    this.state.targetHigh = targetHigh;

    if (this.state.tray && this.state.isCreated) {
      this.updateTrayContextMenuIfChanged();
    }
  }

  private formatDisplayNumber(number: number): string {
    if (number >= MAX_DISPLAY_NUMBER) {
      return MAX_DISPLAY_NUMBER.toString();
    }
    if (number <= MIN_DISPLAY_NUMBER) {
      return MIN_DISPLAY_NUMBER.toString();
    }
    if (Number.isInteger(number)) {
      return number.toString();
    }
    const formatted = number.toFixed(2);
    if (formatted.endsWith('.00')) return formatted.slice(0, -3);
    if (formatted.endsWith('0')) return formatted.slice(0, -1);
    return formatted;
  }

  public createTray(window: BrowserWindow): void {
    if (this.state.isCreated && this.state.tray && !this.state.tray.isDestroyed()) {
      this.state.mainWindow = window;
      return;
    }

    this.state.mainWindow = window;
    this.createStandardTray();
  }

  public destroyTray(): void {
    if (this.state.tray && !this.state.tray.isDestroyed()) {
      this.state.tray.destroy();
    }
    this.state.tray = null;
    this.state.isCreated = false;
    this.lastMenuSignature = '';
  }

  public updateTrayNumber(
    newNumber: number,
    unit: string,
    targetLow?: number,
    targetHigh?: number,
    trendArrow?: number,
    urgentHigh?: number,
    urgentLow?: number,
  ): void {
    this.state.previousNumber = this.state.currentNumber;

    const clampedNumber = Math.max(
      MIN_DISPLAY_NUMBER,
      Math.min(MAX_DISPLAY_NUMBER, newNumber),
    );
    this.state.currentNumber = clampedNumber;
    this.state.displayValue = this.formatDisplayNumber(clampedNumber);
    this.state.statusText = null;
    this.state.currentUnit = unit;

    if (targetLow !== undefined && targetHigh !== undefined) {
      this.state.targetLow = targetLow;
      this.state.targetHigh = targetHigh;
    }
    if (urgentHigh !== undefined && Number.isFinite(urgentHigh)) {
      this.state.urgentHigh = urgentHigh;
    }
    if (urgentLow !== undefined && Number.isFinite(urgentLow)) {
      this.state.urgentLow = urgentLow;
    }
    if (trendArrow !== undefined) {
      this.state.trendArrow = trendArrow;
    }

    if (this.state.tray && this.state.isCreated) {
      this.updateTrayContextMenuIfChanged();
    }
  }

  public updateTrayStatus(statusLabel: string): void {
    this.state.currentNumber = 0;
    this.state.displayValue = '--';
    this.state.statusText = statusLabel;
    if (this.state.tray && this.state.isCreated) {
      this.updateTrayContextMenuIfChanged();
    }
  }

  public hasTray(): boolean {
    return this.state.isCreated && this.state.tray !== null;
  }

  public getCreationState(): boolean {
    return this.state.isCreated;
  }

  private getOrLoadIcon(): Electron.NativeImage {
    if (this.cachedIcon) return this.cachedIcon;

    const possibleAssetDirs = [
      path.join(app.getAppPath(), 'assets'),
      path.join(process.resourcesPath, 'assets'),
      path.join(__dirname, 'assets'),
      path.join(__dirname, '..', 'assets'),
      path.join(__dirname, '..', '..', 'assets'),
    ];

    for (const assetsDir of possibleAssetDirs) {
      if (!fs.existsSync(assetsDir)) continue;
      const fileName =
        process.platform === 'darwin' ? 'tray-logo-16.png' : 'tray-logo.png';
      const iconPath = path.join(assetsDir, fileName);
      if (fs.existsSync(iconPath)) {
        this.cachedIcon = nativeImage.createFromPath(iconPath);
        return this.cachedIcon;
      }
    }

    this.cachedIcon = this.createSimpleIcon();
    return this.cachedIcon;
  }

  private createSimpleIcon(): Electron.NativeImage {
    const size = 16;
    const buffer = Buffer.alloc(size * size * 4);
    const center = size / 2;
    const radius = 6;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - center;
        const dy = y - center;
        if (dx * dx + dy * dy <= radius * radius) {
          const idx = (y * size + x) * 4;
          buffer[idx] = 0;
          buffer[idx + 1] = 51;
          buffer[idx + 2] = 255;
          buffer[idx + 3] = 255;
        }
      }
    }
    return nativeImage.createFromBuffer(buffer, { width: size, height: size });
  }

  private createStandardTray(): void {
    try {
      const trayIcon = this.getOrLoadIcon();
      this.state.tray = new Tray(trayIcon);
      this.setupTrayEventListeners();
      this.lastMenuSignature = '';
      this.updateTrayContextMenuIfChanged();
      this.state.isCreated = true;
    } catch (error) {
      console.error('Failed to create tray instance:', error);
      this.state.isCreated = false;
    }
  }

  private setupTrayEventListeners(): void {
    if (!this.state.tray) return;

    this.state.tray.on('click', () => {
      if (this.state.mainWindow && !this.state.mainWindow.isDestroyed()) {
        if (this.state.mainWindow.isVisible()) {
          this.state.mainWindow.hide();
        } else {
          this.state.mainWindow.showInactive();
        }
        this.updateTrayContextMenuIfChanged(true);
      }
    });
  }

  private updateTrayContextMenuIfChanged(force = false): void {
    if (!this.state.tray || this.state.tray.isDestroyed()) return;

    const isWindowVisible =
      this.state.mainWindow && !this.state.mainWindow.isDestroyed()
        ? this.state.mainWindow.isVisible()
        : false;

    const glyph = TREND_GLYPHS[this.state.trendArrow] || '→';
    const sig = `${this.state.statusText ?? ''}|${this.state.displayValue}|${this.state.currentUnit}|${glyph}|${this.state.targetLow}|${this.state.targetHigh}|${isWindowVisible}`;
    if (!force && sig === this.lastMenuSignature) {
      return;
    }
    this.lastMenuSignature = sig;

    let targetLowLabel = String(Math.round(this.state.targetLow));
    let targetHighLabel = String(Math.round(this.state.targetHigh));
    let targetUnit = 'mg/dL';
    if (this.state.currentUnit === 'mmol/L') {
      targetLowLabel = (this.state.targetLow / 18.0182).toFixed(1);
      targetHighLabel = (this.state.targetHigh / 18.0182).toFixed(1);
      targetUnit = 'mmol/L';
    }

    const readingLine = this.state.statusText
      ? this.state.statusText
      : this.state.currentNumber > 0
        ? `${this.state.displayValue} ${this.state.currentUnit} ${glyph}`
        : '--';

    this.state.tray.setToolTip(`LibreLinkUp Desktop: ${readingLine}`);

    const contextMenuTemplate: Electron.MenuItemConstructorOptions[] = [
      {
        label: `Glucose: ${readingLine}`,
        enabled: false,
      },
      {
        label: `Target Range: ${targetLowLabel}-${targetHighLabel} ${targetUnit}`,
        enabled: false,
      },
      { type: 'separator' },
      !isWindowVisible
        ? {
            label: 'Show App',
            click: () => {
              if (this.state.mainWindow && !this.state.mainWindow.isDestroyed()) {
                if (this.state.mainWindow.isMinimized()) {
                  this.state.mainWindow.restore();
                }
                this.state.mainWindow.showInactive();
              }
              setTimeout(() => this.updateTrayContextMenuIfChanged(true), 100);
            },
          }
        : {
            label: 'Hide App',
            click: () => {
              if (this.state.mainWindow && !this.state.mainWindow.isDestroyed()) {
                this.state.mainWindow.hide();
              }
              setTimeout(() => this.updateTrayContextMenuIfChanged(true), 100);
            },
          },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ];

    this.state.tray.setContextMenu(Menu.buildFromTemplate(contextMenuTemplate));
  }
}

const trayManager = new TrayManager();

export const createTray = (window: BrowserWindow) => trayManager.createTray(window);
export const updateTrayNumber = (
  newNumber: number,
  unit: string,
  targetLow?: number,
  targetHigh?: number,
  trendArrow?: number,
  urgentHigh?: number,
  urgentLow?: number,
) =>
  trayManager.updateTrayNumber(
    newNumber,
    unit,
    targetLow,
    targetHigh,
    trendArrow,
    urgentHigh,
    urgentLow,
  );
export const updateTrayStatus = (statusLabel: string) =>
  trayManager.updateTrayStatus(statusLabel);
export const updateTrayTargets = (targetLow: number, targetHigh: number) =>
  trayManager.updateTargets(targetLow, targetHigh);
export const destroyTray = () => trayManager.destroyTray();
export const hasTray = () => trayManager.hasTray();
export const isTrayCreated = () => trayManager.getCreationState();
