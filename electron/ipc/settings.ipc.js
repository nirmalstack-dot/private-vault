const path = require('node:path');
const fs = require('node:fs');

const ALLOWED_SETTING_KEYS = new Set([
  'auto_lock_minutes',
  'theme',
  'default_import_location',
  'vault_storage_quota_bytes',
  'privacy_mode',
  'user_name',
  'user_initials',
]);

function registerSettingsIpc({
  ipcMain,
  dialog,
  app,
  dbService,
  vaultService,
  backupService,
  thumbnailService,
  getMainWindow,
}) {
  ipcMain.handle('settings:get-all', async () => {
    const settings = dbService.getAllSettings();
    return {
      ...settings,
      vault_storage_location: vaultService.vaultDir,
      app_version: app.getVersion(),
      electron_version: process.versions.electron,
      node_version: process.versions.node,
      platform: process.platform,
    };
  });

  ipcMain.handle('settings:update', async (_event, payload) => {
    vaultService.getVaultKey();
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid settings payload.');
    }

    for (const [key, value] of Object.entries(payload)) {
      if (!ALLOWED_SETTING_KEYS.has(key)) continue;
      dbService.setSetting(key, String(value));
      if (key === 'user_name') {
        const user = dbService.getUser();
        if (user) {
          dbService.updateUserDisplayName(user.id, String(value).trim().slice(0, 60) || 'Vault Owner');
          const initials = String(value)
            .trim()
            .split(/\s+/)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('')
            .slice(0, 2) || 'PV';
          dbService.setSetting('user_initials', initials);
        }
      }
    }

    dbService.logActivity('Settings Updated', null, 'Security or preference configuration saved', 'info');
    return dbService.getAllSettings();
  });

  ipcMain.handle('settings:select-default-import-dir', async () => {
    vaultService.getVaultKey();
    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Select Default Import Folder',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const chosen = res.filePaths[0];
    dbService.setSetting('default_import_location', chosen);
    return chosen;
  });

  ipcMain.handle('settings:create-backup', async (_event, payload) => {
    vaultService.getVaultKey();
    const password = typeof payload?.password === 'string' ? payload.password : '';
    if (password.length < 6) {
      throw new Error('Backup password must be at least 6 characters.');
    }

    const defaultName = `PrivateVault-Backup-${new Date().toISOString().slice(0, 10)}.pvbackup`;
    const saveRes = await dialog.showSaveDialog(getMainWindow(), {
      title: 'Save Encrypted Vault Backup',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'PrivateVault Encrypted Backup', extensions: ['pvbackup'] }],
    });

    if (saveRes.canceled || !saveRes.filePath) {
      return { canceled: true };
    }

    return backupService.createEncryptedBackup(saveRes.filePath, password);
  });

  ipcMain.handle('settings:restore-backup', async (_event, payload) => {
    vaultService.getVaultKey();
    const password = typeof payload?.password === 'string' ? payload.password : '';
    if (!password) {
      throw new Error('Backup password is required.');
    }

    const openRes = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Select Encrypted Vault Backup',
      filters: [{ name: 'PrivateVault Encrypted Backup', extensions: ['pvbackup'] }],
      properties: ['openFile'],
    });

    if (openRes.canceled || !openRes.filePaths.length) {
      return { canceled: true };
    }

    const filePath = openRes.filePaths[0];
    if (!fs.existsSync(filePath)) {
      throw new Error('Selected backup file does not exist.');
    }

    return backupService.restoreFromEncryptedBackup(filePath, password);
  });

  ipcMain.handle('settings:change-vault-location', async () => {
    vaultService.getVaultKey();
    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Select New Vault Storage Location',
      defaultPath: vaultService.vaultDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) {
      return { canceled: true };
    }
    const chosen = path.join(res.filePaths[0], 'PrivateVault-Storage');
    return vaultService.migrateVaultStorage(chosen, thumbnailService);
  });

  ipcMain.handle('settings:toggle-hide-vault-folder', async (_event, payload) => {
    vaultService.getVaultKey();
    const hidden = Boolean(payload?.hidden);
    const res = await vaultService.setVaultFolderHidden(hidden);
    dbService.logActivity(
      'Vault Folder Visibility',
      vaultService.vaultDir,
      hidden ? 'Hidden attribute enabled in Explorer (+AES-256-GCM)' : 'Hidden attribute cleared',
      'info'
    );
    return res;
  });

  ipcMain.handle('settings:audit-vault-storage', async () => {
    vaultService.getVaultKey();
    return vaultService.auditVaultStorage({ verifyTags: true });
  });
}

module.exports = registerSettingsIpc;
