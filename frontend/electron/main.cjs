const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog, shell } = require('electron');
const https = require('https');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');

let mainWindow = null;
let tray = null;
let quitting = false;
let backendProc = null;
let trayTimer = null;

function formatTrayDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function updateTrayTooltip() {
  if (!tray) return;
  const req = http.get('http://127.0.0.1:8000/stats', (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => {
      try {
        const data = JSON.parse(body);
        tray?.setToolTip(`Screen Time Tracker · ${formatTrayDuration(data.total_seconds)} today`);
      } catch {
        tray?.setToolTip('Screen Time Tracker');
      }
    });
  });
  req.on('error', () => tray?.setToolTip('Screen Time Tracker · Offline'));
  req.setTimeout(1500, () => req.destroy());
}

const isDev = !app.isPackaged;
const iconPath = path.join(__dirname, 'app-icon.png');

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

function checkMacUpdate(manual = false) {
  const req = https.get(
    'https://api.github.com/repos/abhijeetmhaske295-blip/screentime-app/releases/latest',
    { headers: { 'User-Agent': 'ScreenTimeTracker' } },
    (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try {
          const rel = JSON.parse(body);
          const latest = (rel.tag_name || '').replace(/^v/, '');
          const current = app.getVersion();
          if (latest && latest !== current) {
            dialog.showMessageBox({
              type: 'info',
              title: 'Update Available',
              message: `Screen Time Tracker v${latest} is available (you have v${current}).`,
              buttons: ['Download Update', 'Later']
            }).then(({ response }) => {
              if (response === 0 && rel.html_url) shell.openExternal(rel.html_url);
            });
          } else if (manual) {
            dialog.showMessageBox({ type: 'info', title: 'Up to Date', message: `You are on the latest version (v${current}).` });
          }
        } catch { /* ignore */ }
      });
    }
  );
  req.on('error', () => {});
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  if (process.platform === 'win32') {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-downloaded', (info) => {
      dialog.showMessageBox({
        type: 'info',
        title: 'Update Ready',
        message: `Version ${info.version} has been downloaded. Restart now to install?`,
        buttons: ['Restart & Update', 'Later']
      }).then(({ response }) => {
        if (response === 0) {
          quitting = true;
          autoUpdater.quitAndInstall();
        }
      });
    });
    setTimeout(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 10000);
    setInterval(() => autoUpdater.checkForUpdatesAndNotify().catch(() => {}), 6 * 60 * 60 * 1000);
  } else if (process.platform === 'darwin') {
    setTimeout(() => checkMacUpdate(false), 10000);
  }
}

function checkForUpdatesManual() {
  if (!app.isPackaged) {
    dialog.showMessageBox({ type: 'info', title: 'Dev Mode', message: 'Updates are only checked in packaged builds.' });
    return;
  }
  if (process.platform === 'win32') {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  } else {
    checkMacUpdate(true);
  }
}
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
    icon: iconPath,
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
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
    { label: 'Check for Updates', click: checkForUpdatesManual },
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
  updateTrayTooltip();
  trayTimer = setInterval(updateTrayTooltip, 60000);
}

ipcMain.handle('get-auto-launch', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('set-auto-launch', (_event, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  return app.getLoginItemSettings().openAtLogin;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => createWindow());
}

app.whenReady().then(async () => {
  await ensureBackendRunning();
  app.setAppUserModelId('local.screentimetracker');
  createTray();
  setupAutoUpdater();

  if (process.argv.includes('--show')) {
    createWindow();
  }
});

app.on('window-all-closed', (e) => { if (!quitting) e.preventDefault(); });

app.on('before-quit', () => {
  if (trayTimer) clearInterval(trayTimer);
  quitting = true;
  if (backendProc && !backendProc.killed) backendProc.kill();
});