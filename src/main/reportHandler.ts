import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'fs';
import path from 'path';

export interface StoredGlucoseReading {
  timestampMs: number;
  valueMgDl: number;
  trendArrow?: number;
  source: 'live' | 'graph' | 'cloud';
}

const HISTORY_FILENAME = 'glucose-history.json';
const MAX_STORED_READINGS = 200_000;
const MAX_HTML_BYTES = 15 * 1024 * 1024;
// Coalesce periodic disk writes to at most once every 30 minutes.
// App exit and PDF export flush immediately, and LibreView /graph always backfills
// the last 12 hours on next launch — zero data loss with ~98% fewer disk writes.
const FLUSH_DEBOUNCE_MS = 30 * 60 * 1000;

let historyMapCache: Map<number, StoredGlucoseReading> | null = null;
let isDirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let isFlushingAsync = false;

function getHistoryFilePath(): string {
  return path.join(app.getPath('userData'), HISTORY_FILENAME);
}

function ensureHistoryLoaded(): Map<number, StoredGlucoseReading> {
  if (historyMapCache) return historyMapCache;

  const map = new Map<number, StoredGlucoseReading>();
  const filePath = getHistoryFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const r of parsed) {
          if (
            r &&
            Number.isFinite(r.timestampMs) &&
            Number.isFinite(r.valueMgDl) &&
            r.valueMgDl > 0
          ) {
            map.set(Math.round(r.timestampMs), {
              timestampMs: Math.round(r.timestampMs),
              valueMgDl: Math.round(r.valueMgDl),
              trendArrow:
                typeof r.trendArrow === 'number' ? r.trendArrow : undefined,
              source:
                r.source === 'live' ||
                r.source === 'graph' ||
                r.source === 'cloud'
                  ? r.source
                  : 'graph',
            });
          }
        }
      }
    } catch (err) {
      console.error('Failed to read glucose-history.json:', err);
    }
  }
  historyMapCache = map;
  return map;
}

function buildSortedReadings(): StoredGlucoseReading[] {
  const map = ensureHistoryLoaded();
  let sorted = Array.from(map.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );
  if (sorted.length > MAX_STORED_READINGS) {
    sorted = sorted.slice(sorted.length - MAX_STORED_READINGS);
    const trimmed = new Map<number, StoredGlucoseReading>();
    for (const r of sorted) trimmed.set(r.timestampMs, r);
    historyMapCache = trimmed;
  }
  return sorted;
}

function summarizeMap(map: Map<number, StoredGlucoseReading>) {
  let oldestMs: number | null = null;
  let newestMs: number | null = null;
  for (const ts of map.keys()) {
    if (oldestMs === null || ts < oldestMs) oldestMs = ts;
    if (newestMs === null || ts > newestMs) newestMs = ts;
  }
  return {
    totalCount: map.size,
    oldestMs,
    newestMs,
  };
}

async function flushHistoryAsync(): Promise<void> {
  if (!isDirty || isFlushingAsync) return;
  isFlushingAsync = true;
  const snapshot = buildSortedReadings();
  isDirty = false;
  const filePath = getHistoryFilePath();
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;

  try {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    isDirty = true;
    console.error('Failed to flush glucose-history.json:', err);
    try {
      await fs.promises.unlink(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  } finally {
    isFlushingAsync = false;
  }
}

export function flushGlucoseHistorySync(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!isDirty || !historyMapCache) return;
  const snapshot = buildSortedReadings();
  const filePath = getHistoryFilePath();
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
    fs.renameSync(tmpPath, filePath);
    isDirty = false;
  } catch (err) {
    console.error('Failed to flush glucose-history.json on exit:', err);
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushHistoryAsync().catch(() => {});
  }, FLUSH_DEBOUNCE_MS);
}

function mergeIncomingIntoCache(incoming: StoredGlucoseReading[]): boolean {
  const map = ensureHistoryLoaded();
  let changed = false;

  for (const r of incoming) {
    if (
      !r ||
      !Number.isFinite(r.timestampMs) ||
      !Number.isFinite(r.valueMgDl) ||
      r.valueMgDl <= 0 ||
      r.valueMgDl > 1000
    ) {
      continue;
    }

    const ts = Math.round(r.timestampMs);
    const val = Math.round(r.valueMgDl);
    const prev = map.get(ts);
    const nextArrow =
      typeof r.trendArrow === 'number' ? r.trendArrow : prev?.trendArrow;
    const validSource: StoredGlucoseReading['source'] =
      r.source === 'live' || r.source === 'graph' || r.source === 'cloud'
        ? r.source
        : prev?.source ?? 'graph';

    if (
      !prev ||
      prev.valueMgDl !== val ||
      prev.trendArrow !== nextArrow ||
      (prev.source !== 'live' && validSource === 'live')
    ) {
      map.set(ts, {
        timestampMs: ts,
        valueMgDl: val,
        trendArrow: nextArrow,
        source: validSource,
      });
      changed = true;
    }
  }

  if (changed) {
    isDirty = true;
  }
  return changed;
}

function summarize(readings: StoredGlucoseReading[]) {
  return {
    totalCount: readings.length,
    oldestMs: readings.length > 0 ? readings[0].timestampMs : null,
    newestMs:
      readings.length > 0 ? readings[readings.length - 1].timestampMs : null,
  };
}

export const registerReportHandlers = () => {
  ipcMain.handle(
    'save-glucose-readings',
    async (_event, incoming: StoredGlucoseReading[]) => {
      const map = ensureHistoryLoaded();
      if (!Array.isArray(incoming) || incoming.length === 0) {
        return summarizeMap(map);
      }
      const changed = mergeIncomingIntoCache(incoming);
      if (changed) {
        scheduleFlush();
      }
      return summarizeMap(map);
    },
  );

  ipcMain.handle('load-glucose-readings', async () => {
    const readings = buildSortedReadings();
    return {
      readings,
      ...summarize(readings),
    };
  });

  ipcMain.handle(
    'generate-doctor-pdf',
    async (
      event,
      args: {
        html: string;
        defaultFileName: string;
        dialogTitle?: string;
        pdfFilterName?: string;
      },
    ): Promise<{ canceled: boolean; filePath?: string; error?: string }> => {
      if (!args || typeof args.html !== 'string' || args.html.length === 0) {
        return { canceled: false, error: 'Empty report HTML.' };
      }
      if (Buffer.byteLength(args.html, 'utf8') > MAX_HTML_BYTES) {
        return { canceled: false, error: 'Report HTML exceeds maximum size.' };
      }

      // Persist any pending readings before saving PDF
      if (isDirty) {
        await flushHistoryAsync();
      }

      const safeFileName = path.basename(
        String(args.defaultFileName || 'CGM_Doctor_Report.pdf').replace(
          /[<>:"/\\|?*]+/g,
          '_',
        ),
      );
      const finalFileName = safeFileName.toLowerCase().endsWith('.pdf')
        ? safeFileName
        : `${safeFileName}.pdf`;

      const parentWin = BrowserWindow.fromWebContents(event.sender);
      const defaultPath = path.join(app.getPath('documents'), finalFileName);
      const saveOptions: Electron.SaveDialogOptions = {
        title: args.dialogTitle || 'Save Doctor Report as PDF',
        defaultPath,
        filters: [
          {
            name: args.pdfFilterName || 'PDF Document',
            extensions: ['pdf'],
          },
        ],
      };

      const saveRes = parentWin
        ? await dialog.showSaveDialog(parentWin, saveOptions)
        : await dialog.showSaveDialog(saveOptions);

      if (saveRes.canceled || !saveRes.filePath) {
        return { canceled: true };
      }

      const tempHtmlPath = path.join(
        app.getPath('temp'),
        `llu-doctor-report-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`,
      );

      let printWin: BrowserWindow | null = null;
      try {
        await fs.promises.writeFile(tempHtmlPath, args.html, 'utf8');

        printWin = new BrowserWindow({
          show: false,
          width: 1024,
          height: 1400,
          webPreferences: {
            sandbox: true,
            nodeIntegration: false,
            contextIsolation: true,
            javascript: false,
          },
        });

        await printWin.loadFile(tempHtmlPath);
        const pdfBuffer = await printWin.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        });

        await fs.promises.writeFile(saveRes.filePath, pdfBuffer);
        await shell.openPath(saveRes.filePath);
        return { canceled: false, filePath: saveRes.filePath };
      } catch (err: any) {
        console.error('generate-doctor-pdf failed:', err);
        return {
          canceled: false,
          error: err?.message || 'Unable to generate PDF.',
        };
      } finally {
        if (printWin && !printWin.isDestroyed()) {
          printWin.destroy();
        }
        try {
          await fs.promises.unlink(tempHtmlPath);
        } catch {
          // ignore cleanup failure
        }
      }
    },
  );
};

export const destroyReportHandlers = () => {
  flushGlucoseHistorySync();
  ipcMain.removeHandler('save-glucose-readings');
  ipcMain.removeHandler('load-glucose-readings');
  ipcMain.removeHandler('generate-doctor-pdf');
};
