import { ipcMain, BrowserWindow } from "electron";
import { createTray, updateTrayNumber, destroyTray } from './../renderer/lib/trayManager';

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
  ipcMain.removeAllListeners('create-tray');
  ipcMain.removeAllListeners('destroy-tray');
};

export const setTrayMainWindow = (window: BrowserWindow | null) => {
  mainWindow = window;
};
