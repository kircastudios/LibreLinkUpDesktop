import { app, BrowserWindow, Rectangle, screen } from 'electron';
import fs from 'fs';
import path from 'path';

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export class WindowStateManager {
  private stateFilePath: string;

  private state: WindowState;

  constructor(
    private windowName: string,
    private defaultState: WindowState,
    private windowMode: 'overlay' | 'overlayTransparent' | 'windowed',
  ) {
    const userDataPath = app.getPath('userData');
    this.stateFilePath = path.join(
      userDataPath,
      `${windowName}-${windowMode}-window-state.json`,
    );
    this.state = this.readState();
  }

  private readState(): WindowState {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf-8'));
      if (
        parsed &&
        typeof parsed.width === 'number' &&
        typeof parsed.height === 'number' &&
        parsed.width >= 200 &&
        parsed.height >= 45
      ) {
        return parsed;
      }
      return this.defaultState;
    } catch {
      return this.defaultState;
    }
  }

  private saveState(state: WindowState): void {
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      fs.writeFileSync(this.stateFilePath, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to save window state:', err);
    }
  }

  private isVisibleOnAnyDisplay(bounds: WindowState): boolean {
    if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number') {
      return true;
    }
    const displays = screen.getAllDisplays();
    return displays.some(({ workArea }) => {
      const overlapX =
        Math.min(bounds.x! + bounds.width, workArea.x + workArea.width) -
        Math.max(bounds.x!, workArea.x);
      const overlapY =
        Math.min(bounds.y! + bounds.height, workArea.y + workArea.height) -
        Math.max(bounds.y!, workArea.y);
      return overlapX >= 40 && overlapY >= 40;
    });
  }

  public manage(window: BrowserWindow): void {
    this.restore(window);

    let saveTimeout: ReturnType<typeof setTimeout> | null = null;
    const scheduleSave = () => {
      if (saveTimeout !== null) {
        clearTimeout(saveTimeout);
      }
      saveTimeout = setTimeout(() => {
        saveTimeout = null;
        if (!window.isDestroyed()) {
          this.save(window.getBounds());
        }
      }, 300);
    };

    window.on('resize', scheduleSave);
    window.on('move', scheduleSave);
    window.on('closed', () => {
      if (saveTimeout !== null) {
        clearTimeout(saveTimeout);
        saveTimeout = null;
      }
    });
  }

  private restore(window: BrowserWindow): void {
    if (this.isVisibleOnAnyDisplay(this.state)) {
      window.setBounds(this.state);
    } else {
      window.setBounds({
        width: this.defaultState.width,
        height: this.defaultState.height,
      });
    }
  }

  private save(bounds: Rectangle): void {
    this.state = {
      ...this.state,
      ...bounds,
    };
    this.saveState(this.state);
  }

  public getState(): WindowState {
    return this.state;
  }
}
