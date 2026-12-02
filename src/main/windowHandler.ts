import { BrowserWindow, ipcMain, app, shell } from 'electron';
import path from 'path';
import { resolveHtmlPath } from './util';
import { WindowModeManager } from './windowMode';

const ALLOWED_WINDOW_ROUTES = new Set([
  '/settings/general',
  '/settings/alert',
  '/settings/report',
  '/settings/account',
  '/dashboard',
  '/login',
]);

export const registerWindowHandlers = () => {
  const windowCache = new Map<string, BrowserWindow>();

  const windowModeManager = new WindowModeManager('main-window');

  // 👉 register window handlers
  ipcMain.on('open-new-window', (_event, rawUrl, rawWidth, rawHeight) => {
    if (typeof rawUrl !== 'string' || !ALLOWED_WINDOW_ROUTES.has(rawUrl)) {
      return;
    }

    const safeWidth = Number.isFinite(Number(rawWidth))
      ? Math.max(400, Math.min(2400, Math.round(Number(rawWidth))))
      : 1024;
    const safeHeight = Number.isFinite(Number(rawHeight))
      ? Math.max(300, Math.min(1800, Math.round(Number(rawHeight))))
      : 768;

    // Check if the window for this URL already exists
    const existing = windowCache.get(rawUrl);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return;
    }

    const newWindow = new BrowserWindow({
      width: safeWidth,
      height: safeHeight,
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

    const targetUrl = new URL(resolveHtmlPath('index.html'));
    targetUrl.searchParams.set('route', rawUrl);
    newWindow.loadURL(targetUrl.toString());
    windowCache.set(rawUrl, newWindow);

    newWindow.on('closed', () => {
      windowCache.delete(rawUrl);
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
