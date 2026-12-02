import { app } from 'electron';
import fs from 'fs';
import path from 'path';

export type WindowMode = 'overlay' | 'windowed' | 'overlayTransparent';

const VALID_MODES = new Set<WindowMode>([
  'overlay',
  'windowed',
  'overlayTransparent',
]);

export class WindowModeManager {
  private filePath: string;

  constructor(private windowName: string) {
    const userDataPath = app.getPath('userData');
    this.filePath = path.join(userDataPath, `${windowName}-window-mode.json`);
  }

  getWindowMode(): WindowMode {
    try {
      const data = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(data);
      if (VALID_MODES.has(parsed?.windowMode)) {
        return parsed.windowMode;
      }
      return 'windowed';
    } catch {
      return 'windowed';
    }
  }

  setWindowMode(mode: WindowMode) {
    const safeMode: WindowMode = VALID_MODES.has(mode) ? mode : 'windowed';
    const data = JSON.stringify({ windowMode: safeMode }, null, 2);
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, data);
    } catch (err) {
      console.error('Failed to save window mode:', err);
    }
  }
}
