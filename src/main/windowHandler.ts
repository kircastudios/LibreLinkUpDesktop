import { BrowserWindow, ipcMain, app, shell } from 'electron';
import path from 'path';
import { resolveHtmlPath } from './util';
import { WindowModeManager } from './windowMode';

interface WindowCache {
  [url: string]: BrowserWindow | undefined;
}

export const registerWindowHandlers = () => {
  const windowCache: WindowCache = {};

  const windowModeManager = new WindowModeManager('main-window');


  // 👉 register window handlers
  ipcMain.on('open-new-window', (event, url, width, height) => {
    // Check if the window for this URL already exists
    const existing = windowCache[url];
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return;
    }

    const newWindow = new BrowserWindow({
      width,
      height,
      webPreferences: {
        webSecurity: false,
        preload: app.isPackaged
          ? path.join(__dirname, 'preload.js')
          : path.join(__dirname, '../../.erb/dll/preload.js'),
      },
    });

    newWindow.webContents.setWindowOpenHandler((edata) => {
      if (/^https?:\/\//i.test(edata.url)) {
        shell.openExternal(edata.url);
      }
      return { action: 'deny' };
    });

    newWindow.loadURL(resolveHtmlPath('index.html'));
    windowCache[url] = newWindow;


    newWindow.on('closed', () => {
      windowCache[url] = undefined;
    });

  });

  ipcMain.on(
    'set-window-mode',
    (event, mode: 'overlay' | 'windowed' | 'overlayTransparent') => {
      windowModeManager.setWindowMode(mode);

      // in order to change window options we need to restart
      app.relaunch();
      app.exit();
    },
  );

  ipcMain.handle('get-window-mode', () => {
    return windowModeManager.getWindowMode();
  });
};

export const destroyWindowHandlers = () => {
  // 👉 destroy window handlers
  ipcMain.removeAllListeners('open-new-window');
  ipcMain.removeAllListeners('set-window-mode');
  ipcMain.removeHandler('get-window-mode');
};
