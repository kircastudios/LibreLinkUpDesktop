import { ipcMain, app, BrowserWindow, Rectangle } from 'electron';
import { pathToFileURL } from 'url';
import {
  applyMainWindowAlwaysOnTop,
  getMainWindow,
  suspendMainWindowState,
} from './main';
import { getMainWindowModeManager } from './windowMode';
import path from 'path';
import fs from 'fs';

interface AudioPaths {
  default: string | null;
  custom: string | null;
}

let cachedAudioPaths: AudioPaths | null = null;
let shakeTimer: ReturnType<typeof setInterval> | null = null;
let shakeOriginBounds: Rectangle | null = null;
let restoreTopTimer: ReturnType<typeof setTimeout> | null = null;

const setupAlertSoundFile = () => {
  const appDataDir = app.getPath('userData');
  const targetFilePath = path.join(appDataDir, 'alert.mp3');

  let sourceFilePath = path.join(
    process.resourcesPath,
    'assets/sounds/alert.mp3',
  );
  if (!app.isPackaged) {
    sourceFilePath = path.join(__dirname, '../../assets/sounds/alert.mp3');
  }

  if (!fs.existsSync(targetFilePath)) {
    try {
      fs.mkdirSync(appDataDir, { recursive: true });
      fs.copyFileSync(sourceFilePath, targetFilePath);
    } catch (err) {
      console.error('Error copying MP3 file:', err);
    }
  }
};

const getAudioFilePath = (): AudioPaths => {
  if (cachedAudioPaths) return cachedAudioPaths;

  const userDataDir = app.getPath('userData');
  const defaultPath = path.join(userDataDir, 'alert.mp3');
  const customPath = path.join(userDataDir, 'custom-alert.mp3');

  cachedAudioPaths = {
    default: fs.existsSync(defaultPath)
      ? pathToFileURL(defaultPath).href
      : null,
    custom: fs.existsSync(customPath) ? pathToFileURL(customPath).href : null,
  };
  return cachedAudioPaths;
};

const MAX_CUSTOM_SOUND_BYTES = 10 * 1024 * 1024;

const uploadCustomAlertSoundFile = (fileData: Array<number>) => {
  if (
    !Array.isArray(fileData) ||
    fileData.length === 0 ||
    fileData.length > MAX_CUSTOM_SOUND_BYTES
  ) {
    throw new Error('Custom alert sound file is empty or exceeds 10 MB limit.');
  }
  const appDataDir = app.getPath('userData');
  const targetFilePath = path.join(appDataDir, 'custom-alert.mp3');

  try {
    fs.mkdirSync(appDataDir, { recursive: true });
    const fileBuffer = Buffer.from(fileData);
    fs.writeFileSync(targetFilePath, fileBuffer);
    cachedAudioPaths = null;
    return targetFilePath;
  } catch (error) {
    console.error('uploadCustomAlertSoundFile custom MP3 file:', error);
    throw new Error('Failed to save custom MP3 file.');
  }
};

const SHAKE_OFFSETS_X = [-10, 10, -8, 8, -6, 6, -4, 4, -2, 2, 0];
const SHAKE_STEP_MS = 40;

const stopShake = (targetWindow?: BrowserWindow | null) => {
  if (shakeTimer !== null) {
    clearInterval(shakeTimer);
    shakeTimer = null;
  }
  if (shakeOriginBounds && targetWindow && !targetWindow.isDestroyed()) {
    try {
      targetWindow.setBounds(shakeOriginBounds, false);
    } catch {
      // ignore if window already closing
    }
  }
  shakeOriginBounds = null;
  suspendMainWindowState(false);
};

export const shakeWindowWithoutFocus = (win: BrowserWindow) => {
  if (
    win.isDestroyed() ||
    !win.isVisible() ||
    win.isMinimized() ||
    win.isMaximized() ||
    win.isFullScreen()
  ) {
    return;
  }

  // Reuse original bounds if a previous shake is still running so window never drifts
  const origin = shakeOriginBounds ? { ...shakeOriginBounds } : win.getBounds();
  if (shakeTimer !== null) {
    clearInterval(shakeTimer);
    shakeTimer = null;
  }

  shakeOriginBounds = origin;
  suspendMainWindowState(true);

  let step = 0;
  shakeTimer = setInterval(() => {
    if (win.isDestroyed()) {
      stopShake(null);
      return;
    }
    const dx = SHAKE_OFFSETS_X[step];
    try {
      win.setBounds(
        {
          x: origin.x + dx,
          y: origin.y,
          width: origin.width,
          height: origin.height,
        },
        false,
      );
    } catch {
      stopShake(null);
      return;
    }

    step += 1;
    if (step >= SHAKE_OFFSETS_X.length) {
      stopShake(win);
    }
  }, SHAKE_STEP_MS);
};

export const registerAlertHandler = () => {
  setupAlertSoundFile();

  ipcMain.on('trigger-warning-alerts', (_event, alertOptions) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed() || !alertOptions) {
      return;
    }

    const modeManager = getMainWindowModeManager();

    // FOCUS-SAFE: NEVER call mainWindow.focus(), mainWindow.show(), or mainWindow.restore()
    // so fullscreen games and active foreground applications never lose focus.
    if (alertOptions.bringToFrontEnabled && !mainWindow.isMinimized()) {
      if (!mainWindow.isVisible()) {
        mainWindow.showInactive();
      }
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
      mainWindow.moveTop();

      if (restoreTopTimer !== null) {
        clearTimeout(restoreTopTimer);
      }
      restoreTopTimer = setTimeout(() => {
        restoreTopTimer = null;
        const win = getMainWindow();
        if (!win || win.isDestroyed()) return;
        const pinned = modeManager.getAlwaysOnTop();
        applyMainWindowAlwaysOnTop(win, pinned, false);
      }, 3500);
    }

    if (alertOptions.shakeWindowEnabled !== false) {
      shakeWindowWithoutFocus(mainWindow);
    }

    if (alertOptions.flashWindowEnabled) {
      mainWindow.flashFrame(true);
    }
  });

  ipcMain.handle('get-alert-sound-file', async () => {
    return getAudioFilePath();
  });

  ipcMain.handle('upload-custom-alert-sound', async (_event, fileData) => {
    return uploadCustomAlertSoundFile(fileData);
  });
};

export const destroyAlertHandler = () => {
  if (restoreTopTimer !== null) {
    clearTimeout(restoreTopTimer);
    restoreTopTimer = null;
  }
  stopShake(getMainWindow());
  ipcMain.removeAllListeners('set-custom-sound');
  ipcMain.removeAllListeners('trigger-warning-alerts');
  ipcMain.removeHandler('get-alert-sound-file');
  ipcMain.removeHandler('upload-custom-alert-sound');
};
