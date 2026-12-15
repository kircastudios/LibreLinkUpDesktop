import { ipcMain, BrowserWindow } from 'electron';
import {
  createTray,
  updateTrayNumber,
  updateTrayStatus,
  destroyTray,
} from './../renderer/lib/trayManager';

let mainWindow: BrowserWindow | null = null;

export const registerTrayHandler = () => {
  ipcMain.on(
    'update-tray-number',
    (
      _event,
      number: number,
      unit: string,
      targetLow?: number,
      targetHigh?: number,
      trendArrow?: number,
      urgentHigh?: number,
      urgentLow?: number,
    ) => {
      try {
        updateTrayNumber(
          number,
          unit,
          targetLow,
          targetHigh,
          trendArrow,
          urgentHigh,
          urgentLow,
        );
      } catch (error) {
        console.error('Error updating tray number:', error);
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            createTray(mainWindow);
            updateTrayNumber(
              number,
              unit,
              targetLow,
              targetHigh,
              trendArrow,
              urgentHigh,
              urgentLow,
            );
          }
        } catch (fallbackError) {
          console.error('Tray fallback recovery failed:', fallbackError);
        }
      }
    },
  );

  ipcMain.on('update-tray-status', (_event, statusLabel: unknown) => {
    if (typeof statusLabel !== 'string') return;
    try {
      updateTrayStatus(statusLabel.slice(0, 80));
    } catch (error) {
      console.error('Error updating tray status:', error);
    }
  });

  ipcMain.on('create-tray', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      createTray(mainWindow);
    }
  });

  ipcMain.on('destroy-tray', () => {
    destroyTray();
  });
};

export const destroyTrayHandler = () => {
  ipcMain.removeAllListeners('update-tray-number');
  ipcMain.removeAllListeners('update-tray-status');
  ipcMain.removeAllListeners('create-tray');
  ipcMain.removeAllListeners('destroy-tray');
};

export const setTrayMainWindow = (window: BrowserWindow | null) => {
  mainWindow = window;
};
