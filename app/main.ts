import path from 'node:path';
import { app, dialog, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { MenuChoice } from '../core/bridge.ts';
import { findHome, type Home } from '../core/home.ts';
import { Link, MIN_VERSION } from '../core/link.ts';
import { connectBridge } from './bridge.ts';
import { MENU } from './channels.ts';
import { registerPages, servePages } from './pages.ts';
import { openWindow } from './window.ts';

/** Filled in by scripts/build.ts: false only in a release. */
declare const DEVELOPMENT: boolean;

/** A new version is looked for by the user, in the browser: the app itself asks nothing on the internet. */
const RELEASES = 'https://github.com/theVosCache/mcp-suite-ai-bus-mcp-local/releases';

/**
 * A test, or a try by a script: it never takes the focus, has no Dock icon and shows no window or dialog, because somebody works on this Mac
 * meanwhile. Only in development; the released app does not know it.
 */
const QUIET = DEVELOPMENT && process.env['AIBUS_TEST_QUIET'] === '1';
if (QUIET && process.platform === 'darwin') app.setActivationPolicy('accessory');

app.enableSandbox();
registerPages();

let home: Home | null = null;
try {
  home = findHome(process.env, DEVELOPMENT);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  // Before the app is ready this is a dialog on macOS, which waits for a click; a test cannot click it.
  if (QUIET) console.error(message);
  else dialog.showErrorBox('AI Bus Local', message);
  app.exit(1);
}

if (home !== null) {
  // Next to the test home, so a development build shares nothing with the real app. aibus's own folder stays aibus's.
  if (DEVELOPMENT) app.setPath('userData', `${home.folder}-app`);
  if (app.requestSingleInstanceLock()) run(home);
  else app.quit();
}

function run(home: Home): void {
  const link = new Link({
    home,
    env: process.env,
    // To try another aibus than the installed one. Only in development.
    ...(DEVELOPMENT && process.env['AIBUS_PROGRAM'] !== undefined ? { program: process.env['AIBUS_PROGRAM'] } : {}),
  });
  let window: BrowserWindow | null = null;
  const open = (): void => {
    if (window !== null) {
      if (QUIET) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      return;
    }
    window = openWindow(DEVELOPMENT, QUIET);
    window.on('closed', () => {
      window = null;
    });
  };

  connectBridge(link, () => window?.webContents ?? null);
  app.on('second-instance', open);
  app.on('activate', () => {
    if (app.isReady()) open();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });

  // aibus is not stopped: the user's agents use it too.
  let stopped = false;
  app.on('will-quit', (event) => {
    if (stopped) return;
    event.preventDefault();
    void link.stop().finally(() => {
      stopped = true;
      // Not at once: with nothing to wait for, this runs while Electron still stops the first try, and it takes no second one then.
      setImmediate(() => { app.quit(); });
    });
  });

  void app.whenReady().then(async () => {
    // The packaged app has its icon in the bundle; `npm start` runs Electron's own.
    if (!app.isPackaged) app.dock?.setIcon(path.join(import.meta.dirname, '..', 'build', 'icon.png'));
    app.setAboutPanelOptions({ applicationName: 'AI Bus Local', applicationVersion: app.getVersion(), version: '', copyright: '© 2026 theVosCache', credits: `A window on the aibus that runs on this computer.\nNeeds aibus ${MIN_VERSION} or newer.` });
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu((choice) => {
      open();
      window?.webContents.send(MENU, choice);
    })));
    await servePages(path.join(import.meta.dirname, 'ui'));
    link.start();
    open();
  });
}

/** The screens with the keys macOS apps use for that. The single letters of the TUI work in the page: a letter in the menu would also be taken while typing. */
function menu(choose: (choice: MenuChoice) => void): MenuItemConstructorOptions[] {
  const item = (label: string, choice: MenuChoice, accelerator?: string): MenuItemConstructorOptions => ({ label, ...(accelerator === undefined ? {} : { accelerator }), click: () => { choose(choice); } });
  return [
    {
      label: 'AI Bus Local',
      submenu: [
        { role: 'about', label: 'About AI Bus Local' },
        { label: 'Look for a New Version…', click: () => { void shell.openExternal(RELEASES); } },
        { type: 'separator' },
        ...(process.platform === 'darwin' ? [{ role: 'services' }, { type: 'separator' }, { role: 'hide', label: 'Hide AI Bus Local' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }] as const : []),
        { role: 'quit', label: 'Quit AI Bus Local' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Go',
      submenu: [
        item('Open', 'open', 'CmdOrCtrl+1'), item('Closed', 'closed', 'CmdOrCtrl+2'), item('Agents', 'agents', 'CmdOrCtrl+3'), item('History', 'history', 'CmdOrCtrl+4'), item('Buses', 'buses', 'CmdOrCtrl+5'),
        { type: 'separator' },
        item('Next Bus, or All', 'next-bus', 'CmdOrCtrl+B'),
        { type: 'separator' },
        item('Earlier Day', 'earlier', 'CmdOrCtrl+['), item('Later Day', 'later', 'CmdOrCtrl+]'),
      ],
    },
    { label: 'Bus', submenu: [item('Add a Bus…', 'add-bus', 'CmdOrCtrl+N'), { type: 'separator' }, item('Sync Now', 'sync', 'CmdOrCtrl+Shift+S'), item('Restart aibus…', 'restart')] },
    {
      label: 'View',
      submenu: [...(DEVELOPMENT ? [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }] as const : []), { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [item('Keyboard', 'keys')] },
  ];
}
