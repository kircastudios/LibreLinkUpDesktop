import { BrowserWindow, ipcMain, app, shell } from 'electron';
import path from 'path';
import { resolveHtmlPath } from './util';
import { getMainWindowModeManager } from './windowMode';
import {
  applyMainWindowAlwaysOnTop,
  applyMainWindowPresentation,
  getMainWindow,
} from './main';

const ALLOWED_WINDOW_ROUTES = new Set([
  '/settings/general',
  '/settings/alert',
  '/settings/report',
  '/settings/cloud',
  '/settings/account',
  '/onboarding',
  '/dashboard',
  '/login',
]);

export const registerWindowHandlers = () => {
  const windowCache = new Map<string, BrowserWindow>();
  const windowModeManager = getMainWindowModeManager();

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

    const buildTargetUrl = (route: string) => {
      const targetUrl = new URL(resolveHtmlPath('index.html'));
      targetUrl.searchParams.set('route', route);
      return targetUrl.toString();
    };

    // All /settings/* routes share a single Settings window (sidebar switches tabs),
    // so opening Report while General is open focuses the same window instead of duplicating it.
    const cacheKey = rawUrl.startsWith('/settings/') ? 'settings' : rawUrl;

    const existing = windowCache.get(cacheKey);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      const currentRoute = new URL(
        existing.webContents.getURL() || 'about:blank',
      ).searchParams.get('route');
      if (currentRoute !== rawUrl) {
        existing.loadURL(buildTargetUrl(rawUrl));
      }
      existing.show();
      existing.focus();
      return;
    }

    const newWindow = new BrowserWindow({
      width: safeWidth,
      height: safeHeight,
      title: 'LibreLinkUp Desktop',
      autoHideMenuBar: process.platform !== 'darwin',
      webPreferences: {
        webSecurity: false,
        spellcheck: false,
        v8CacheOptions: 'none',
        preload: app.isPackaged
          ? path.join(__dirname, 'preload.js')
          : path.join(__dirname, '../../.erb/dll/preload.js'),
      },
    });
    if (process.platform !== 'darwin' && process.env.NODE_ENV !== 'development') {
      newWindow.setMenu(null);
    }

    newWindow.webContents.setWindowOpenHandler((edata) => {
      if (/^https?:\/\//i.test(edata.url)) {
        shell.openExternal(edata.url);
      }
      return { action: 'deny' };
    });

    newWindow.loadURL(buildTargetUrl(rawUrl));
    windowCache.set(cacheKey, newWindow);

    newWindow.on('closed', () => {
      if (windowCache.get(cacheKey) === newWindow) {
        windowCache.delete(cacheKey);
      }
    });
  });

  ipcMain.on('set-window-mode', (_event, mode: string) => {
    windowModeManager.setWindowMode(mode);

    // Changing transparent/frame options requires restarting Electron
    app.relaunch();
    app.exit();
  });

  ipcMain.handle('get-window-mode', () => {
    return windowModeManager.getWindowMode();
  });

  ipcMain.handle('get-always-on-top', () => {
    return windowModeManager.getAlwaysOnTop();
  });

  ipcMain.handle('set-always-on-top', (_event, rawFlag: unknown) => {
    const flag = Boolean(rawFlag);
    windowModeManager.setAlwaysOnTop(flag);
    const mainWin = getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      applyMainWindowAlwaysOnTop(mainWin, flag, true);
      return { ok: true, alwaysOnTop: mainWin.isAlwaysOnTop() };
    }
    return { ok: true, alwaysOnTop: flag };
  });

  ipcMain.handle('get-skip-taskbar', () => {
    return windowModeManager.getSkipTaskbar();
  });

  ipcMain.handle('set-skip-taskbar', (_event, rawFlag: unknown) => {
    const flag = Boolean(rawFlag);
    windowModeManager.setSkipTaskbar(flag);
    const mainWin = getMainWindow();
    if (
      mainWin &&
      !mainWin.isDestroyed() &&
      typeof mainWin.setSkipTaskbar === 'function'
    ) {
      mainWin.setSkipTaskbar(flag);
      // Re-assert Always-on-Top after changing taskbar style so Windows 11 DWM preserves Z-order
      applyMainWindowAlwaysOnTop(
        mainWin,
        windowModeManager.getAlwaysOnTop(),
        true,
      );
    }
    return { ok: true, skipTaskbar: flag };
  });

  ipcMain.on('set-window-presentation', (event, kind: unknown) => {
    if (kind !== 'auth' && kind !== 'dashboard') return;
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const mainWin = getMainWindow();
    if (!senderWin || !mainWin || senderWin.id !== mainWin.id) return;
    applyMainWindowPresentation(kind);
  });

  ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.minimize();
    }
  });

  ipcMain.on('window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });
};

export const destroyWindowHandlers = () => {
  ipcMain.removeAllListeners('open-new-window');
  ipcMain.removeAllListeners('set-window-mode');
  ipcMain.removeAllListeners('set-window-presentation');
  ipcMain.removeAllListeners('window-minimize');
  ipcMain.removeAllListeners('window-close');
  ipcMain.removeHandler('get-window-mode');
  ipcMain.removeHandler('get-always-on-top');
  ipcMain.removeHandler('set-always-on-top');
  ipcMain.removeHandler('get-skip-taskbar');
  ipcMain.removeHandler('set-skip-taskbar');
};
