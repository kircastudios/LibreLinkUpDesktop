import { ipcMain, app } from "electron";
import { pathToFileURL } from "url";
import { getMainWindow } from './main';
import { WindowModeManager } from './windowMode';
import path from 'path';
import fs from 'fs';

const setupAlertSoundFile = () => {
  const appDataDir = app.getPath('userData');
  const targetFilePath = path.join(appDataDir, 'alert.mp3');

  let sourceFilePath = path.join(process.resourcesPath, 'assets/sounds/alert.mp3');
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

const getAudioFilePath = () => {
  const defaultPath = path.join(app.getPath('userData'), 'alert.mp3');
  const customPath = path.join(app.getPath('userData'), 'custom-alert.mp3');

  return {
    default: fs.existsSync(defaultPath) ? pathToFileURL(defaultPath).href : null,
    custom: fs.existsSync(customPath) ? pathToFileURL(customPath).href : null,
  };
};

const MAX_CUSTOM_SOUND_BYTES = 10 * 1024 * 1024;

const uploadCustomAlertSoundFile = (fileData: Array<number>) => {
  if (!Array.isArray(fileData) || fileData.length === 0 || fileData.length > MAX_CUSTOM_SOUND_BYTES) {
    throw new Error('Custom alert sound file is empty or exceeds 10 MB limit.');
  }
  const appDataDir = app.getPath('userData');
  const targetFilePath = path.join(appDataDir, 'custom-alert.mp3');

  try {
    fs.mkdirSync(appDataDir, { recursive: true });
    const fileBuffer = Buffer.from(fileData);
    fs.writeFileSync(targetFilePath, fileBuffer);
    return targetFilePath;
  } catch (error) {
    console.error('uploadCustomAlertSoundFile custom MP3 file:', error);
    throw new Error('Failed to save custom MP3 file.');
  }
};

export const registerAlertHandler = () => {
  setupAlertSoundFile();

  ipcMain.on("trigger-warning-alerts", (_event, alertOptions) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed() || !alertOptions) {
      return;
    }
    if (alertOptions.bringToFrontEnabled) {
      const windowModeManager = new WindowModeManager('main-window');
      const windowMode = windowModeManager.getWindowMode();
      const shouldStayOnTop = windowMode === 'overlay' || windowMode === 'overlayTransparent';
      mainWindow.setAlwaysOnTop(true);
      mainWindow.show();
      mainWindow.setAlwaysOnTop(shouldStayOnTop);
      mainWindow.focus();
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
  ipcMain.removeAllListeners("set-custom-sound");
  ipcMain.removeAllListeners("trigger-warning-alerts");
  ipcMain.removeHandler('get-alert-sound-file');
  ipcMain.removeHandler('upload-custom-alert-sound');
};
