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

function getHistoryFilePath(): string {
  return path.join(app.getPath('userData'), HISTORY_FILENAME);
}

function readHistoryFile(): StoredGlucoseReading[] {
  const filePath = getHistoryFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Failed to read glucose-history.json:', err);
    return [];
  }
}

function writeHistoryFileAtomic(readings: StoredGlucoseReading[]): void {
  const filePath = getHistoryFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(readings), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function mergeStoredReadings(
  existing: StoredGlucoseReading[],
  incoming: StoredGlucoseReading[],
): StoredGlucoseReading[] {
  const byTs = new Map<number, StoredGlucoseReading>();
  for (const r of existing) {
    if (
      r &&
      Number.isFinite(r.timestampMs) &&
      Number.isFinite(r.valueMgDl) &&
      r.valueMgDl > 0
    ) {
      byTs.set(r.timestampMs, r);
    }
  }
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
    const prev = byTs.get(r.timestampMs);
    const validSource =
      r.source === 'live' || r.source === 'graph' || r.source === 'cloud'
        ? r.source
        : prev?.source ?? 'graph';
    byTs.set(r.timestampMs, {
      timestampMs: Math.round(r.timestampMs),
      valueMgDl: Math.round(r.valueMgDl),
      trendArrow:
        typeof r.trendArrow === 'number' ? r.trendArrow : prev?.trendArrow,
      source: validSource,
    });
  }
  const sorted = Array.from(byTs.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );
  return sorted.length > MAX_STORED_READINGS
    ? sorted.slice(sorted.length - MAX_STORED_READINGS)
    : sorted;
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
      if (!Array.isArray(incoming) || incoming.length === 0) {
        return summarize(readHistoryFile());
      }
      const existing = readHistoryFile();
      const merged = mergeStoredReadings(existing, incoming);
      writeHistoryFileAtomic(merged);
      return summarize(merged);
    },
  );

  ipcMain.handle('load-glucose-readings', async () => {
    const readings = readHistoryFile();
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
        fs.writeFileSync(tempHtmlPath, args.html, 'utf8');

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

        fs.writeFileSync(saveRes.filePath, pdfBuffer);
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
          if (fs.existsSync(tempHtmlPath)) {
            fs.unlinkSync(tempHtmlPath);
          }
        } catch {
          // ignore cleanup failure
        }
      }
    },
  );
};

export const destroyReportHandlers = () => {
  ipcMain.removeHandler('save-glucose-readings');
  ipcMain.removeHandler('load-glucose-readings');
  ipcMain.removeHandler('generate-doctor-pdf');
};
