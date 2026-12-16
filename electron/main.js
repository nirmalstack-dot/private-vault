const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, dialog, protocol, nativeImage, safeStorage } = require('electron');

const DatabaseService = require('./services/database.service');
const VaultService = require('./services/vault.service');
const ThumbnailService = require('./services/thumbnail.service');
const { FileService } = require('./services/file.service');
const BackupService = require('./services/backup.service');
const encryption = require('./services/encryption.service');

const registerAuthIpc = require('./ipc/auth.ipc');
const registerFilesIpc = require('./ipc/files.ipc');
const registerFoldersIpc = require('./ipc/folders.ipc');
const registerSettingsIpc = require('./ipc/settings.ipc');

// Register custom encrypted media streaming scheme before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'pv-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow = null;
let dbService = null;
let vaultService = null;
let thumbnailService = null;
let fileService = null;
let backupService = null;

function getMainWindow() {
  return mainWindow;
}

function getResourcePath(...segments) {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, ...segments);
  }
  return path.join(__dirname, '..', ...segments);
}

function registerMediaProtocol() {
  protocol.handle('pv-media', async (request) => {
    try {
      if (!vaultService || !vaultService.isUnlocked()) {
        return new Response('Vault Locked', { status: 401 });
      }
      const vaultKey = vaultService.getVaultKey();
      const url = new URL(request.url);
      const kind = url.hostname; // 'thumb' or 'file'
      const fileId = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (!fileId || fileId.includes('..') || fileId.includes('/')) {
        return new Response('Invalid media identifier', { status: 400 });
      }

      const file = dbService.getFileById(fileId);
      if (!file) {
        return new Response('Not Found', { status: 404 });
      }

      if (kind === 'thumb') {
        if (file.thumbnail_path && fs.existsSync(file.thumbnail_path)) {
          const thumbBuf = await thumbnailService.readDecryptedThumbnail(file.thumbnail_path, file.id, vaultKey);
          if (thumbBuf) {
            return new Response(thumbBuf, {
              status: 200,
              headers: {
                'Content-Type': 'image/jpeg',
                'Cache-Control': 'no-store',
              },
            });
          }
        }
        // Fallback for images without pre-generated thumb (e.g. WebP/GIF)
        if (file.file_type === 'image' && file.file_size <= 25 * 1024 * 1024) {
          const { buffer } = await encryption.decryptByteRange(
            file.encrypted_path,
            vaultKey,
            file.id,
            0,
            Math.max(0, file.file_size - 1)
          );
          return new Response(buffer, {
            status: 200,
            headers: {
              'Content-Type': file.mime_type,
              'Cache-Control': 'no-store',
            },
          });
        }
        return new Response('No Thumbnail', { status: 404 });
      }

      if (kind === 'file') {
        if (!fs.existsSync(file.encrypted_path)) {
          return new Response('Encrypted File Missing', { status: 404 });
        }

        const totalSize = Number(file.file_size || 0);
        const rangeHeader = request.headers.get('range');

        if (rangeHeader && totalSize > 0) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
          if (!match) {
            return new Response('Invalid Range', { status: 416 });
          }
          const start = match[1] ? Number(match[1]) : 0;
          const maxChunkWindow = 4 * 1024 * 1024; // Stream <= 4 MB per HTTP 206 slice
          const requestedEnd = match[2] ? Number(match[2]) : Math.min(totalSize - 1, start + maxChunkWindow - 1);
          const end = Math.min(totalSize - 1, requestedEnd);

          if (start >= totalSize || start > end) {
            return new Response('Range Not Satisfiable', {
              status: 416,
              headers: { 'Content-Range': `bytes */${totalSize}` },
            });
          }

          const { buffer } = await encryption.decryptByteRange(file.encrypted_path, vaultKey, file.id, start, end);
          return new Response(buffer, {
            status: 206,
            headers: {
              'Content-Type': file.mime_type,
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Content-Length': String(buffer.length),
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-store',
            },
          });
        }

        // Full response (used for images, PDFs, small files)
        const { buffer } = await encryption.decryptByteRange(
          file.encrypted_path,
          vaultKey,
          file.id,
          0,
          Math.max(0, totalSize - 1)
        );
        return new Response(buffer, {
          status: 200,
          headers: {
            'Content-Type': file.mime_type,
            'Content-Length': String(buffer.length),
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          },
        });
      }

      return new Response('Unknown media target', { status: 400 });
    } catch (err) {
      return new Response(err.message || 'Decryption error', { status: 500 });
    }
  });
}

function createWindow() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const iconPath = getResourcePath('resources', 'icons', iconFile);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#090B12',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false);
  });

  // Block external navigation & popup windows
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  const configPath = path.join(userDataDir, 'vault-config.json');
  let vaultDir = path.join(userDataDir, 'vault-storage');
  try {
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (cfg?.vaultDir && typeof cfg.vaultDir === 'string') {
        vaultDir = path.resolve(cfg.vaultDir);
      }
    }
  } catch {
    // Fallback to default userData/vault-storage
  }
  const dbPath = path.join(userDataDir, 'database', 'privatevault.db');
  const tempDir = path.join(app.getPath('temp'), 'privatevault-session');
  const migrationsDir = app.isPackaged
    ? getResourcePath('database', 'migrations')
    : path.join(__dirname, '..', 'database', 'migrations');

  dbService = new DatabaseService(dbPath, migrationsDir).init();
  vaultService = new VaultService({ dbService, vaultDir, tempDir, safeStorage, configPath });
  await vaultService.init();

  thumbnailService = new ThumbnailService({
    thumbsDir: vaultService.thumbsDir,
    nativeImage,
  });

  fileService = new FileService({
    dbService,
    vaultService,
    thumbnailService,
  });

  backupService = new BackupService({
    dbService,
    vaultService,
  });

  registerMediaProtocol();

  // Window control IPC
  ipcMain.handle('window:control', (_event, action) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('window:state', () => {
    return { isMaximized: Boolean(mainWindow && mainWindow.isMaximized()) };
  });

  registerAuthIpc({ ipcMain, vaultService, getMainWindow });
  registerFilesIpc({
    ipcMain,
    dialog,
    app,
    dbService,
    vaultService,
    fileService,
    thumbnailService,
    getMainWindow,
  });
  registerFoldersIpc({ ipcMain, dbService, vaultService });
  registerSettingsIpc({
    ipcMain,
    dialog,
    app,
    dbService,
    vaultService,
    backupService,
    thumbnailService,
    getMainWindow,
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', async () => {
  try {
    if (vaultService) {
      await vaultService.lockVault('exit');
    }
    if (dbService) {
      dbService.close();
    }
  } catch {
    // ignore shutdown cleanup errors
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
