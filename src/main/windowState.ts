import { app, BrowserWindow, Rectangle, screen } from 'electron';
import fs from 'fs';
import path from 'path';
import type { WindowMode } from './windowMode';

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export class WindowStateManager {
  private stateFilePath: string;
  private state: WindowState;
  private lastSavedKey = '';
  private suspended = false;
  private saveTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private windowName: string,
    private defaultState: WindowState,
    private windowMode: WindowMode,
    private positionOnly = false,
  ) {
    const userDataPath = app.getPath('userData');
    this.stateFilePath = path.join(
      userDataPath,
      `${windowName}-${windowMode}-window-state.json`,
    );
    this.state = this.readState();
    this.lastSavedKey = this.serializeKey(this.state);
  }

  private serializeKey(s: WindowState): string {
    return `${s.x ?? ''},${s.y ?? ''},${s.width},${s.height}`;
  }

  private readState(): WindowState {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf-8'));
      if (this.positionOnly) {
        if (
          parsed &&
          typeof parsed.x === 'number' &&
          typeof parsed.y === 'number'
        ) {
          return {
            width: this.defaultState.width,
            height: this.defaultState.height,
            x: parsed.x,
            y: parsed.y,
          };
        }
        return { ...this.defaultState };
      }

      if (
        parsed &&
        typeof parsed.width === 'number' &&
        typeof parsed.height === 'number' &&
        parsed.width >= 200 &&
        parsed.height >= 45
      ) {
        return parsed;
      }
      return { ...this.defaultState };
    } catch {
      return { ...this.defaultState };
    }
  }

  private saveStateAsync(state: WindowState): void {
    const key = this.serializeKey(state);
    if (key === this.lastSavedKey) return;
    this.lastSavedKey = key;

    const payload = JSON.stringify(state);
    fs.promises
      .mkdir(path.dirname(this.stateFilePath), { recursive: true })
      .then(() => fs.promises.writeFile(this.stateFilePath, payload, 'utf-8'))
      .catch((err) => console.error('Failed to save window state:', err));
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

  public setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended && this.saveTimeout !== null) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
  }

  public manage(window: BrowserWindow): void {
    this.restore(window);

    const scheduleSave = () => {
      if (this.suspended) return;
      if (this.saveTimeout !== null) {
        clearTimeout(this.saveTimeout);
      }
      this.saveTimeout = setTimeout(() => {
        this.saveTimeout = null;
        if (!this.suspended && !window.isDestroyed()) {
          this.save(window.getBounds());
        }
      }, 1000);
    };

    if (!this.positionOnly) {
      window.on('resize', scheduleSave);
    }
    window.on('move', scheduleSave);
    window.on('closed', () => {
      if (this.saveTimeout !== null) {
        clearTimeout(this.saveTimeout);
        this.saveTimeout = null;
      }
    });
  }

  public restore(window: BrowserWindow): void {
    if (window.isDestroyed()) return;
    const target: WindowState = this.positionOnly
      ? {
          width: this.defaultState.width,
          height: this.defaultState.height,
          x: this.state.x,
          y: this.state.y,
        }
      : this.state;

    if (
      typeof target.x === 'number' &&
      typeof target.y === 'number' &&
      this.isVisibleOnAnyDisplay(target)
    ) {
      window.setBounds({
        x: Math.round(target.x),
        y: Math.round(target.y),
        width: Math.round(target.width),
        height: Math.round(target.height),
      });
    } else {
      window.setSize(
        Math.round(this.defaultState.width),
        Math.round(this.defaultState.height),
      );
    }
  }

  private save(bounds: Rectangle): void {
    if (this.positionOnly) {
      this.state = {
        width: this.defaultState.width,
        height: this.defaultState.height,
        x: bounds.x,
        y: bounds.y,
      };
    } else {
      this.state = {
        ...this.state,
        ...bounds,
      };
    }
    this.saveStateAsync(this.state);
  }

  public getState(): WindowState {
    return this.state;
  }
}
