import { app } from 'electron';
import fs from 'fs';
import path from 'path';

export type WindowMode = 'overlay' | 'overlayTransparent';

const VALID_MODES = new Set<WindowMode>(['overlay', 'overlayTransparent']);

interface PersistedWindowPrefs {
  windowMode: WindowMode;
  alwaysOnTop: boolean;
  skipTaskbar: boolean;
}

export class WindowModeManager {
  private filePath: string;
  private cache: PersistedWindowPrefs | null = null;

  constructor(private windowName: string) {
    const userDataPath = app.getPath('userData');
    this.filePath = path.join(userDataPath, `${windowName}-window-mode.json`);
  }

  private loadPrefs(): PersistedWindowPrefs {
    if (this.cache) return this.cache;
    try {
      const data = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(data);
      const mode: WindowMode = VALID_MODES.has(parsed?.windowMode)
        ? parsed.windowMode
        : 'overlay';
      const alwaysOnTop =
        typeof parsed?.alwaysOnTop === 'boolean' ? parsed.alwaysOnTop : true;
      const skipTaskbar =
        typeof parsed?.skipTaskbar === 'boolean' ? parsed.skipTaskbar : true;
      this.cache = { windowMode: mode, alwaysOnTop, skipTaskbar };
      return this.cache;
    } catch {
      this.cache = { windowMode: 'overlay', alwaysOnTop: true, skipTaskbar: true };
      return this.cache;
    }
  }

  private persist(sync = false): void {
    if (!this.cache) return;
    const data = JSON.stringify(this.cache, null, 2);
    if (sync) {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, data, 'utf8');
      } catch (err) {
        console.error('Failed to save window mode:', err);
      }
      return;
    }
    fs.promises
      .mkdir(path.dirname(this.filePath), { recursive: true })
      .then(() => fs.promises.writeFile(this.filePath, data, 'utf8'))
      .catch((err) => console.error('Failed to save window prefs:', err));
  }

  getWindowMode(): WindowMode {
    return this.loadPrefs().windowMode;
  }

  setWindowMode(mode: string): void {
    const safeMode: WindowMode = VALID_MODES.has(mode as WindowMode)
      ? (mode as WindowMode)
      : 'overlay';
    const cur = this.loadPrefs();
    if (cur.windowMode === safeMode) return;
    this.cache = { ...cur, windowMode: safeMode };
    // Sync write before app.relaunch()
    this.persist(true);
  }

  getAlwaysOnTop(): boolean {
    return this.loadPrefs().alwaysOnTop;
  }

  setAlwaysOnTop(flag: boolean): void {
    const cur = this.loadPrefs();
    if (cur.alwaysOnTop === flag) return;
    this.cache = { ...cur, alwaysOnTop: flag };
    this.persist(false);
  }

  getSkipTaskbar(): boolean {
    return this.loadPrefs().skipTaskbar;
  }

  setSkipTaskbar(flag: boolean): void {
    const cur = this.loadPrefs();
    if (cur.skipTaskbar === flag) return;
    this.cache = { ...cur, skipTaskbar: flag };
    this.persist(false);
  }
}

let sharedMainManager: WindowModeManager | null = null;

export function getMainWindowModeManager(): WindowModeManager {
  if (!sharedMainManager) {
    sharedMainManager = new WindowModeManager('main-window');
  }
  return sharedMainManager;
}
