const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const DEFAULT_DATABASE_URL = 'postgresql://testuser:testpassword@localhost:5432/factoryledgerdb';
const DEFAULT_PORT = 5199;

app.setName('FactoryLedger');

let mainWindow = null;
let splashWindow = null;
let backendProcess = null;
let activePort = null;
let isQuitting = false;

function buildEnhancedPath() {
  const candidates = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/local/sbin',
  ];

  for (const base of ['/opt/homebrew/opt', '/usr/local/opt']) {
    try {
      if (fs.existsSync(base)) {
        for (const entry of fs.readdirSync(base)) {
          if (entry.startsWith('postgresql')) {
            const binDir = path.join(base, entry, 'bin');
            if (fs.existsSync(binDir)) {
              candidates.push(binDir);
            }
          }
        }
      }
    } catch {
      // Ignore permission/read errors on optional Homebrew paths
    }
  }

  const existing = (process.env.PATH || '').split(':').filter(Boolean);
  return Array.from(new Set([...candidates, ...existing])).join(':');
}

const ENHANCED_PATH = buildEnhancedPath();

function getLogsDir() {
  const dir = path.join(app.getPath('home'), 'Library', 'Logs', 'FactoryLedger');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function appendDesktopLog(line) {
  try {
    const logFile = path.join(getLogsDir(), 'desktop.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`);
  } catch {
    // Ignore logging errors
  }
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadOrCreateConfig() {
  const configPath = getConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });

  let config = {};
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      appendDesktopLog(`Failed to parse config.json, regenerating defaults: ${err.message}`);
    }
  }

  let updated = false;
  if (!config.databaseUrl) {
    config.databaseUrl = DEFAULT_DATABASE_URL;
    updated = true;
  }
  if (!config.jwtSecret) {
    config.jwtSecret = crypto.randomBytes(48).toString('hex');
    updated = true;
  }
  if (!config.port) {
    config.port = DEFAULT_PORT;
    updated = true;
  }

  if (updated || !fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  }

  return config;
}

function getResourcePaths() {
  if (app.isPackaged) {
    return {
      backendDir: path.join(process.resourcesPath, 'backend'),
      frontendDistDir: path.join(process.resourcesPath, 'frontend-dist'),
    };
  }
  return {
    backendDir: path.resolve(__dirname, '../backend'),
    frontendDistDir: path.resolve(__dirname, '../frontend/dist'),
  };
}

function parseDatabaseHostPort(databaseUrl) {
  try {
    const parsed = new URL(databaseUrl);
    return {
      host: parsed.hostname || 'localhost',
      port: Number(parsed.port) || 5432,
    };
  } catch {
    return { host: 'localhost', port: 5432 };
  }
}

function checkTcpPort(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(ok);
      }
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function findBrewBinary() {
  for (const candidate of ['/opt/homebrew/bin/brew', '/usr/local/bin/brew']) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function tryStartHomebrewPostgres() {
  const brewBin = findBrewBinary();
  if (!brewBin) {
    appendDesktopLog('Homebrew not found; cannot auto-start PostgreSQL.');
    return false;
  }

  let formula = null;
  try {
    const { stdout } = await execFileAsync(brewBin, ['list', '--formula'], {
      env: { ...process.env, PATH: ENHANCED_PATH },
      timeout: 8000,
    });
    const formulas = stdout
      .split(/\s+/)
      .filter((f) => f === 'postgresql' || f.startsWith('postgresql@'))
      .sort()
      .reverse();
    formula = formulas[0] || null;
  } catch (err) {
    appendDesktopLog(`brew list failed: ${err.message}`);
  }

  if (!formula) {
    appendDesktopLog('No Homebrew postgresql formula detected.');
    return false;
  }

  try {
    appendDesktopLog(`Attempting to start Homebrew service: ${formula}`);
    await execFileAsync(brewBin, ['services', 'start', formula], {
      env: { ...process.env, PATH: ENHANCED_PATH },
      timeout: 15000,
    });
    return true;
  } catch (err) {
    appendDesktopLog(`brew services start ${formula} failed: ${err.message}`);
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensurePostgresReachable(databaseUrl) {
  const { host, port } = parseDatabaseHostPort(databaseUrl);
  if (await checkTcpPort(host, port)) {
    return true;
  }

  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLocal) {
    updateSplashStatus('Starting local PostgreSQL service…');
    const started = await tryStartHomebrewPostgres();
    if (started) {
      for (let i = 0; i < 24; i += 1) {
        if (await checkTcpPort(host, port)) {
          return true;
        }
        await sleep(500);
      }
    }
  }

  return false;
}

function findAvailablePort(preferredPort) {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.unref();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.once('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const { port } = fallback.address();
        fallback.close(() => resolve(port));
      });
    });
    tester.listen(preferredPort, '127.0.0.1', () => {
      tester.close(() => resolve(preferredPort));
    });
  });
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

async function startBackend(config) {
  const { backendDir, frontendDistDir } = getResourcePaths();
  const entryFile = path.join(backendDir, 'src', 'index.js');

  if (!fs.existsSync(entryFile)) {
    throw new Error(`Backend entry not found at ${entryFile}`);
  }
  if (!fs.existsSync(frontendDistDir)) {
    throw new Error(`Frontend bundle not found at ${frontendDistDir}`);
  }

  const port = await findAvailablePort(Number(config.port) || DEFAULT_PORT);
  activePort = port;
  const logsDir = getLogsDir();

  appendDesktopLog(`Starting backend on 127.0.0.1:${port} using ${entryFile}`);

  const env = {
    ...process.env,
    PATH: ENHANCED_PATH,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    DATABASE_URL: config.databaseUrl,
    JWT_SECRET: config.jwtSecret,
    STATIC_DIR: frontendDistDir,
    LOG_DIR: logsDir,
    FRONTEND_URL: `http://127.0.0.1:${port}`,
    REQUIRE_COMPANY_APPROVAL: 'false',
    REQUIRE_EMAIL_VERIFICATION: 'false',
  };

  let earlyExitError = null;
  let stderrBuffer = '';

  const child = spawn(process.execPath, [entryFile], {
    cwd: backendDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProcess = child;

  child.stdout.on('data', (chunk) => {
    appendDesktopLog(`[backend:out] ${chunk.toString().trimEnd()}`);
  });
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    stderrBuffer += text;
    appendDesktopLog(`[backend:err] ${text.trimEnd()}`);
  });
  child.on('exit', (code, signal) => {
    appendDesktopLog(`Backend exited (code=${code}, signal=${signal})`);
    if (!isQuitting) {
      earlyExitError = new Error(
        `Backend stopped unexpectedly (exit code ${code ?? signal}).\n\n${stderrBuffer.slice(-800)}`
      );
    }
    if (backendProcess === child) {
      backendProcess = null;
    }
  });

  for (let i = 0; i < 75; i += 1) {
    if (earlyExitError) {
      throw earlyExitError;
    }
    if (await checkHealth(port)) {
      appendDesktopLog(`Backend healthy on http://127.0.0.1:${port}`);
      return port;
    }
    await sleep(200);
  }

  throw new Error(`Timed out waiting for FactoryLedger server on port ${port}.`);
}

function stopBackend() {
  if (!backendProcess || backendProcess.killed) {
    return;
  }
  const proc = backendProcess;
  backendProcess = null;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      try {
        if (!proc.killed) {
          proc.kill('SIGKILL');
        }
      } catch {
        // Already exited
      }
    }, 2500).unref();
  } catch {
    // Ignore kill error
  }
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 360,
    height: 260,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#fafaf9',
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function updateSplashStatus(text) {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.webContents
      .executeJavaScript(`document.getElementById('status').textContent = ${JSON.stringify(text)};`)
      .catch(() => {});
  }
}

function closeSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.close();
  }
  splashWindow = null;
}

const APP_ICON_PATH = path.join(__dirname, 'build', 'mac-app-logo.png');

function createMainWindow(port) {
  const url = `http://127.0.0.1:${port}`;
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'FactoryLedger',
    icon: fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined,
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith(`http://127.0.0.1:${port}`) || targetUrl.startsWith(`http://localhost:${port}`)) {
      return { action: 'allow' };
    }
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    closeSplashWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(url);
}

function setupAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              {
                label: 'Open Configuration…',
                click: () => shell.openPath(getConfigPath()),
              },
              {
                label: 'Open Logs Folder',
                click: () => shell.openPath(getLogsDir()),
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function bootstrap() {
  if (process.platform === 'darwin' && app.dock && fs.existsSync(APP_ICON_PATH)) {
    app.dock.setIcon(APP_ICON_PATH);
  }
  createSplashWindow();
  setupAppMenu();

  while (true) {
    const config = loadOrCreateConfig();
    updateSplashStatus('Connecting to local PostgreSQL…');

    const dbReady = await ensurePostgresReachable(config.databaseUrl);
    if (!dbReady) {
      const { host, port } = parseDatabaseHostPort(config.databaseUrl);
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'PostgreSQL Not Reachable',
        message: 'FactoryLedger could not connect to PostgreSQL',
        detail:
          `Unable to reach PostgreSQL at ${host}:${port}.\n\n` +
          `Make sure Homebrew PostgreSQL is running (e.g. "brew services start postgresql@17") ` +
          `or update databaseUrl in:\n${getConfigPath()}`,
        buttons: ['Retry', 'Open Config', 'Quit'],
        defaultId: 0,
        cancelId: 2,
      });

      if (response === 0) {
        continue;
      }
      if (response === 1) {
        await shell.openPath(getConfigPath());
        continue;
      }
      app.quit();
      return;
    }

    try {
      updateSplashStatus('Starting FactoryLedger server…');
      const port = await startBackend(config);
      updateSplashStatus('Loading dashboard…');
      createMainWindow(port);
      return;
    } catch (err) {
      appendDesktopLog(`Bootstrap error: ${err.stack || err.message}`);
      stopBackend();
      const { response } = await dialog.showMessageBox({
        type: 'error',
        title: 'Startup Error',
        message: 'FactoryLedger failed to start',
        detail: `${err.message}\n\nLogs: ${getLogsDir()}`,
        buttons: ['Retry', 'Open Logs', 'Quit'],
        defaultId: 0,
        cancelId: 2,
      });

      if (response === 0) {
        continue;
      }
      if (response === 1) {
        await shell.openPath(getLogsDir());
        continue;
      }
      app.quit();
      return;
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(bootstrap);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && activePort) {
      createMainWindow(activePort);
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopBackend();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
