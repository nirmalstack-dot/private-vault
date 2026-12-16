function registerAuthIpc({ ipcMain, vaultService, getMainWindow }) {
  ipcMain.handle('auth:status', async () => {
    return vaultService.getAuthStatus();
  });

  ipcMain.handle('auth:setup', async (_event, payload) => {
    if (!payload || typeof payload.password !== 'string') {
      throw new Error('Password is required.');
    }
    const displayName =
      typeof payload.displayName === 'string' && payload.displayName.trim()
        ? payload.displayName.trim().slice(0, 60)
        : 'Vault Owner';
    return vaultService.setupVault(payload.password, displayName);
  });

  ipcMain.handle('auth:unlock', async (_event, payload) => {
    if (!payload || typeof payload.password !== 'string') {
      return { ok: false, error: 'Password is required.' };
    }
    return vaultService.unlockVault(payload.password);
  });

  ipcMain.handle('auth:recover', async (_event, payload) => {
    if (!payload || typeof payload.recoveryKey !== 'string' || typeof payload.newPassword !== 'string') {
      return { ok: false, error: 'Recovery key and new password are required.' };
    }
    return vaultService.recoverWithKey(payload.recoveryKey, payload.newPassword);
  });

  ipcMain.handle('auth:change-password', async (_event, payload) => {
    if (!payload || typeof payload.currentPassword !== 'string' || typeof payload.newPassword !== 'string') {
      return { ok: false, error: 'Current and new passwords are required.' };
    }
    return vaultService.changePassword(payload.currentPassword, payload.newPassword);
  });

  ipcMain.handle('auth:verify-password', async (_event, payload) => {
    if (!payload || typeof payload.password !== 'string') return false;
    return vaultService.verifyCurrentPassword(payload.password);
  });

  ipcMain.handle('auth:lock', async () => {
    return vaultService.lockVault('manual');
  });

  ipcMain.handle('auth:touch', async () => {
    if (vaultService.isUnlocked()) {
      vaultService.touchActivity();
    }
    return { ok: true };
  });

  // Notify renderer when auto-lock triggers in the background
  vaultService.onLock((reason) => {
    const win = getMainWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send('vault:locked', { reason });
    }
  });
}

module.exports = registerAuthIpc;
