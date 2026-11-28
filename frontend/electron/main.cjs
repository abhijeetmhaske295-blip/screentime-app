const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen } = require('electron');
const path = require('path');

let mainWindow = null;
let widgetWindow = null;
let tray = null;
let quitting = false;

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');

let backendProc = null;

function isBackendHealthy() {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8000/health', (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => { req.destroy(); resolve(false); });
  });
}

async function ensureBackendRunning() {
  if (!app.isPackaged) return;
  if (await isBackendHealthy()) return;

  const exeName = process.platform === 'win32' ? 'screentime-backend.exe' : 'screentime-backend';
  const backendBin = path.join(process.resourcesPath, 'backend', exeName);
  if (!fs.existsSync(backendBin)) return;

  backendProc = spawn(backendBin, [], {
    windowsHide: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      SCREENTIME_DB_PATH: path.join(app.getPath('userData'), 'screentime.db')
    }
  });
}

const isDev = !app.isPackaged;
const iconPath = path.join(__dirname, 'app-icon.png');

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: 'Screen Time Tracker',
    icon: path.join(__dirname, 'app-icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });

  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.show();
    return;
  }

  const { workArea } = screen.getPrimaryDisplay();
  const width = 256;
  const height = 96;

  widgetWindow = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 16,
    y: workArea.y + workArea.height - height - 16,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'Screen Time Widget',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });

  widgetWindow.loadFile(path.join(__dirname, 'widget.html'));
  widgetWindow.once('ready-to-show', () => widgetWindow.showInactive());

  widgetWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      widgetWindow.hide();
    }
  });

  widgetWindow.on('closed', () => {
    widgetWindow = null;
  });
}

function toggleWidget() {
  if (!widgetWindow || widgetWindow.isDestroyed()) {
    createWidgetWindow();
  } else if (widgetWindow.isVisible()) {
    widgetWindow.hide();
  } else {
    widgetWindow.showInactive();
  }
}

function createTray() {
  let icon = nativeImage.createFromPath(iconPath);

  if (icon.isEmpty()) {
    console.error('Tray icon missing:', iconPath);
    app.quit();
    return;
  }

  tray = new Tray(icon);
  tray.setToolTip('Screen Time Tracker');

  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Screen Time Tracker', click: createWindow },
    { label: 'Show / Hide Desktop Widget', click: toggleWidget },
    { type: 'separator' },
    {
      label: 'Quit Tracker App',
      click: () => {
        quitting = true;
        app.quit();
      }
    }
  ]));

  tray.on('click', createWindow);
}

ipcMain.handle('get-auto-launch', () => {
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('set-auto-launch', (_event, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  return app.getLoginItemSettings().openAtLogin;
});

ipcMain.on('open-dashboard', createWindow);
ipcMain.on('hide-widget', () => {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.hide();
  }
});

app.whenReady().then(async () => {
  await ensureBackendRunning();
  app.setAppUserModelId('local.screentimetracker');
  createTray();
  createWidgetWindow();

  // Open dashboard window only when explicitly requested.
  if (process.argv.includes('--show')) {
    createWindow();
  }
});

app.on('before-quit', () => {
  if (backendProc && !backendProc.killed) backendProc.kill();
  quitting = true;
});