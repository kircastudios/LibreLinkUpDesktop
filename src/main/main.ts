/* eslint global-require: off, no-console: off, promise/always-return: off */
import path from 'path';
import { app, BrowserWindow, session, shell } from 'electron';
import MenuBuilder from './menu';
import { resolveHtmlPath } from './util';
import { WindowStateManager, WindowState } from './windowState';
import { getMainWindowModeManager, WindowMode } from './windowMode';
import { registerWindowHandlers, destroyWindowHandlers } from './windowHandler';
import { registerLogoutHandler, destroyLogoutHandler } from './logoutHandler';
import { registerRefreshHandler, destroyRefreshHandler } from './refreshHandler';
import { registerAlertHandler, destroyAlertHandler } from './alertHandler';
import {
  registerTrayHandler,
  destroyTrayHandler,
  setTrayMainWindow,
} from './trayHandler';
import {
  registerReportHandlers,
  destroyReportHandlers,
  flushGlucoseHistorySync,
} from './reportHandler';
import {
  registerStartupHandler,
  destroyStartupHandler,
} from './startupHandler';
import {
  registerCloudflareHandlers,
  destroyCloudflareHandlers,
} from './cloudflareHandler';
import { destroyTray } from './../renderer/lib/trayManager';

// Minimize Chromium disk I/O & memory footprint:
// - API calls are always no-cache (no HTTP disk cache or shader disk cache needed)
// - Disable background networking, component updater, and domain reliability telemetry
// - Guide V8 to optimize for low memory footprint and collect garbage earlier
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disk-cache-size', '1');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch(
  'js-flags',
  '--optimize-for-size --max-old-space-size=96',
);

// In opaque overlay mode (default), disable GPU hardware acceleration to eliminate GPU/VRAM overhead
// and avoid competing with fullscreen games; keep GPU enabled for transparent DWM alpha composition.
if (getMainWindowModeManager().getWindowMode() !== 'overlayTransparent') {
  app.disableHardwareAcceleration();
}

if (process.platform === 'win32') {
  app.setAppUserModelId('rocks.poopjournal.librelinkupdesktop');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let mainWindowStateManager: WindowStateManager | null = null;
let isQuitting = false;
let currentPresentation: 'auth' | 'dashboard' = 'dashboard';

const isDebug =
  process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

if (isDebug) {
  require('electron-debug')();
}

const installExtensions = async () => {
  const installer = require('electron-devtools-installer');
  const forceDownload = !!process.env.UPGRADE_EXTENSIONS;
  const extensions = ['REACT_DEVELOPER_TOOLS'];

  return installer
    .default(
      extensions.map((name) => installer[name]),
      forceDownload,
    )
    .catch(console.log);
};

const OVERLAY_DEFAULT: WindowState = { width: 340, height: 150 };
const TRANSPARENT_DEFAULT: WindowState = { width: 290, height: 54 };

const getWindowOptions = (
  windowMode: WindowMode,
  alwaysOnTop: boolean,
  skipTaskbar: boolean,
): Electron.BrowserWindowConstructorOptions => {
  const baseOptions: Electron.BrowserWindowConstructorOptions = {
    show: false,
    title: 'LibreLinkUp Desktop',
    minWidth: 240,
    minHeight: 76,
    webPreferences: {
      webSecurity: false,
      spellcheck: false,
      v8CacheOptions: 'none',
      preload: app.isPackaged
        ? path.join(__dirname, 'preload.js')
        : path.join(__dirname, '../../.erb/dll/preload.js'),
    },
    resizable: true,
    movable: true,
    frame: false,
    alwaysOnTop,
    skipTaskbar,
  };

  if (windowMode === 'overlayTransparent') {
    return {
      ...baseOptions,
      width: TRANSPARENT_DEFAULT.width,
      height: TRANSPARENT_DEFAULT.height,
      minWidth: 260,
      minHeight: 48,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      hasShadow: false,
    };
  }

  return {
    ...baseOptions,
    width: OVERLAY_DEFAULT.width,
    height: OVERLAY_DEFAULT.height,
  };
};

export const suspendMainWindowState = (suspended: boolean) => {
  mainWindowStateManager?.setSuspended(suspended);
};

/**
 * Applies true TopMost Z-order on Windows 11 & macOS without stealing focus.
 * - Uses 'screen-saver' level (+1) because Electron's default 'floating' level is
 *   placed BELOW the Windows Taskbar and gets demoted by fullscreen/borderless apps.
 * - Forces a false->true reset + moveTop() when pinning so Windows DWM reliably
 *   recalculates Z-order even after setSkipTaskbar() or focus changes.
 */
export const applyMainWindowAlwaysOnTop = (
  win: BrowserWindow | null,
  pinned: boolean,
  forceReset = false,
) => {
  if (!win || win.isDestroyed()) return;
  if (pinned) {
    if (forceReset) {
      win.setAlwaysOnTop(false);
    }
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    if (win.isVisible() && !win.isMinimized()) {
      win.moveTop();
    }
  } else {
    win.setAlwaysOnTop(false, 'normal');
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(false);
    }
  }
};

export const applyMainWindowPresentation = (kind: 'auth' | 'dashboard') => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const modeManager = getMainWindowModeManager();
  const mode = modeManager.getWindowMode();
  const pinned = modeManager.getAlwaysOnTop();
  const skipTaskbar = modeManager.getSkipTaskbar();

  if (kind === 'auth') {
    if (currentPresentation === 'auth') return;
    currentPresentation = 'auth';
    mainWindowStateManager?.setSuspended(true);
    applyMainWindowAlwaysOnTop(mainWindow, false);
    if (typeof mainWindow.setSkipTaskbar === 'function') {
      mainWindow.setSkipTaskbar(false);
    }
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(640, 560);
    mainWindow.setSize(780, 740);
    mainWindow.center();
    return;
  }

  currentPresentation = 'dashboard';
  if (mode === 'overlayTransparent') {
    mainWindow.setMinimumSize(260, 48);
    mainWindow.setResizable(false);
    mainWindowStateManager?.restore(mainWindow);
  } else {
    mainWindow.setMinimumSize(240, 76);
    mainWindow.setResizable(true);
    mainWindowStateManager?.restore(mainWindow);
  }
  // Apply skipTaskbar BEFORE Always-on-Top so Windows 11 DWM never demotes TopMost Z-order
  if (typeof mainWindow.setSkipTaskbar === 'function') {
    mainWindow.setSkipTaskbar(skipTaskbar);
  }
  applyMainWindowAlwaysOnTop(mainWindow, pinned, true);
  mainWindowStateManager?.setSuspended(false);
};

const createWindow = async () => {
  if (isDebug) {
    await installExtensions();
  }

  const modeManager = getMainWindowModeManager();
  const windowMode = modeManager.getWindowMode();
  const alwaysOnTop = modeManager.getAlwaysOnTop();
  const skipTaskbar = modeManager.getSkipTaskbar();

  const windowOptions = getWindowOptions(windowMode, alwaysOnTop, skipTaskbar);

  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.isPrimary = true;

  const defaultState =
    windowMode === 'overlayTransparent' ? TRANSPARENT_DEFAULT : OVERLAY_DEFAULT;
  mainWindowStateManager = new WindowStateManager(
    'main',
    defaultState,
    windowMode,
    windowMode === 'overlayTransparent',
  );
  mainWindowStateManager.manage(mainWindow);

  applyMainWindowAlwaysOnTop(mainWindow, alwaysOnTop, false);

  mainWindow.loadURL(resolveHtmlPath('index.html'));

  mainWindow.on('ready-to-show', () => {
    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined');
    }
    if (process.env.START_MINIMIZED) {
      mainWindow.minimize();
    } else {
      mainWindow.show();
      if (
        currentPresentation === 'dashboard' &&
        modeManager.getAlwaysOnTop()
      ) {
        applyMainWindowAlwaysOnTop(mainWindow, true, true);
      }
    }

    setTrayMainWindow(mainWindow);
  });

  // On Windows 11, focus shifts to borderless games, fullscreen video, or taskbar can demote
  // TopMost Z-order. Re-assert focus-safely on blur/move when pinned in dashboard mode.
  const reassertPinnedTopMost = () => {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      currentPresentation !== 'dashboard' ||
      !modeManager.getAlwaysOnTop() ||
      !mainWindow.isVisible() ||
      mainWindow.isMinimized()
    ) {
      return;
    }
    mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    mainWindow.moveTop();
  };

  mainWindow.on('blur', reassertPinnedTopMost);
  mainWindow.on('moved', reassertPinnedTopMost);

  mainWindow.on('close', (event) => {
    if (process.platform === 'darwin' && !isQuitting) {
      event.preventDefault();
      try {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.hide();
        }
      } catch {
        // no-op
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    mainWindowStateManager = null;
    setTrayMainWindow(null);
    destroyTray();
  });

  if (process.platform === 'darwin' || isDebug) {
    const menuBuilder = new MenuBuilder(mainWindow);
    menuBuilder.buildMenu();
  } else {
    mainWindow.setMenu(null);
  }

  mainWindow.webContents.setWindowOpenHandler((edata) => {
    if (/^https?:\/\//i.test(edata.url)) {
      shell.openExternal(edata.url);
    }
    return { action: 'deny' };
  });
};

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    flushGlucoseHistorySync();
  });

  app.on('will-quit', () => {
    flushGlucoseHistorySync();
    destroyWindowHandlers();
    destroyLogoutHandler();
    destroyRefreshHandler();
    destroyAlertHandler();
    destroyTrayHandler();
    destroyReportHandlers();
    destroyStartupHandler();
    destroyCloudflareHandlers();
    destroyTray();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app
    .whenReady()
    .then(() => {
      // Strip Set-Cookie headers from LibreView & Cloudflare Worker API responses:
      // both authenticate strictly via Bearer/key headers, so ignoring Set-Cookie
      // stops Chromium from flushing SQLite Network\Cookies & Cookies-journal to disk every minute.
      session.defaultSession.webRequest.onHeadersReceived(
        {
          urls: [
            'https://*.libreview.io/*',
            'https://*.libreview.ru/*',
            'https://*.workers.dev/*',
          ],
        },
        (details, callback) => {
          const headers = details.responseHeaders;
          if (headers) {
            for (const key of Object.keys(headers)) {
              if (key.toLowerCase() === 'set-cookie') {
                delete headers[key];
              }
            }
          }
          callback({ responseHeaders: headers });
        },
      );

      createWindow();
      app.on('activate', () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createWindow();
        } else {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      });
    })
    .catch(console.log);

  registerWindowHandlers();
  registerLogoutHandler();
  registerRefreshHandler();
  registerAlertHandler();
  registerTrayHandler();
  registerReportHandlers();
  registerStartupHandler();
  registerCloudflareHandlers();
}

export const getMainWindow = () => mainWindow;
