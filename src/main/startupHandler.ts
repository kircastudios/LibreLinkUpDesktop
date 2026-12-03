import { app, ipcMain } from 'electron';

function isAutoLaunchSupported(): boolean {
  return process.platform === 'win32' || process.platform === 'darwin';
}

export const registerStartupHandler = () => {
  ipcMain.handle('get-auto-launch', () => {
    const supported = isAutoLaunchSupported();
    if (!supported) {
      return {
        supported: false,
        enabled: false,
        isPackaged: app.isPackaged,
      };
    }

    try {
      const settings = app.getLoginItemSettings(
        process.platform === 'win32' && app.isPackaged
          ? { path: app.getPath('exe') }
          : undefined,
      );
      return {
        supported: true,
        enabled: Boolean(settings?.openAtLogin),
        isPackaged: app.isPackaged,
      };
    } catch (err) {
      console.error('get-auto-launch failed:', err);
      return {
        supported: true,
        enabled: false,
        isPackaged: app.isPackaged,
      };
    }
  });

  ipcMain.handle('set-auto-launch', (_event, rawEnabled: unknown) => {
    if (typeof rawEnabled !== 'boolean') {
      return {
        ok: false,
        supported: isAutoLaunchSupported(),
        enabled: false,
        error: 'Invalid boolean argument.',
      };
    }

    const supported = isAutoLaunchSupported();
    if (!supported) {
      return {
        ok: false,
        supported: false,
        enabled: false,
      };
    }

    try {
      const exePath = app.getPath('exe');
      const winOpts =
        process.platform === 'win32' && app.isPackaged ? { path: exePath } : {};

      app.setLoginItemSettings({
        openAtLogin: rawEnabled,
        ...winOpts,
      });

      const updated = app.getLoginItemSettings(
        process.platform === 'win32' && app.isPackaged ? { path: exePath } : undefined,
      );

      return {
        ok: true,
        supported: true,
        enabled: Boolean(updated?.openAtLogin),
      };
    } catch (err: any) {
      console.error('set-auto-launch failed:', err);
      return {
        ok: false,
        supported: true,
        enabled: false,
        error: err?.message || 'Unable to update startup setting.',
      };
    }
  });
};

export const destroyStartupHandler = () => {
  ipcMain.removeHandler('get-auto-launch');
  ipcMain.removeHandler('set-auto-launch');
};
