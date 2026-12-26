import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, screen } from 'electron';
import { keepInside, ORIGIN } from './pages.ts';

interface Place {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

const file = (): string => path.join(app.getPath('userData'), 'window.json');

/** Where the window was the last time, when that is still on a screen. */
function lastPlace(): Place {
  const usual = { width: 1240, height: 800 };
  try {
    const { x, y, width, height } = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, unknown>;
    if (![x, y, width, height].every(Number.isInteger)) return usual;
    const place = { x, y, width, height } as Required<Place>;
    const { workArea } = screen.getDisplayMatching(place);
    const seen = place.x < workArea.x + workArea.width - 80 && place.x + place.width > workArea.x + 80 && place.y >= workArea.y && place.y < workArea.y + workArea.height - 40;
    return seen ? place : usual;
  } catch {
    return usual;
  }
}

/** `quiet`: the window is there and works, but is never on screen. */
export function openWindow(development: boolean, quiet: boolean): BrowserWindow {
  const window = new BrowserWindow({
    ...lastPlace(),
    minWidth: 680,
    minHeight: 480,
    title: 'aibus local',
    backgroundColor: '#0F172A',
    show: false,
    // No title bar: macOS draws its buttons on the sidebar.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      devTools: development,
      // A page nobody sees is slowed down, and a test would wait for it.
      backgroundThrottling: !quiet,
    },
  });
  keepInside(window.webContents);
  window.once('ready-to-show', () => {
    if (quiet) return;
    // Opened hidden, as `open -j` and a login item can: the window waits until the user comes to the app.
    if (process.platform === 'darwin' && app.isHidden()) {
      app.once('did-become-active', () => {
        if (!window.isDestroyed()) window.show();
      });
    } else window.show();
  });
  window.on('close', () => {
    try {
      fs.writeFileSync(file(), JSON.stringify(window.getNormalBounds()));
    } catch {
      // the next time it opens at its usual size
    }
  });
  void window.loadURL(`${ORIGIN}/index.html`);

  return window;
}
