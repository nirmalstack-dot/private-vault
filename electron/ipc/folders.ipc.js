const crypto = require('node:crypto');

function registerFoldersIpc({ ipcMain, dbService, vaultService }) {
  ipcMain.handle('folders:list', async () => {
    vaultService.getVaultKey();
    return dbService.listFolders();
  });

  ipcMain.handle('folders:create', async (_event, payload) => {
    vaultService.getVaultKey();
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    if (!name || name.length > 80) {
      throw new Error('Folder name must be between 1 and 80 characters.');
    }
    const color =
      typeof payload?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(payload.color)
        ? payload.color
        : '#8B5CF6';
    const id = crypto.randomUUID();
    dbService.createFolder(id, name, color);
    dbService.logActivity('Collection Created', name, 'New encrypted collection created', 'success');
    return { ok: true, id, folder_name: name, color };
  });

  ipcMain.handle('folders:rename', async (_event, payload) => {
    vaultService.getVaultKey();
    const id = typeof payload?.id === 'string' ? payload.id : '';
    const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
    if (!id || !name || name.length > 80) {
      throw new Error('Valid folder ID and name are required.');
    }
    dbService.renameFolder(id, name);
    dbService.logActivity('Collection Renamed', name, 'Collection renamed', 'info');
    return { ok: true };
  });

  ipcMain.handle('folders:delete', async (_event, payload) => {
    vaultService.getVaultKey();
    const id = typeof payload?.id === 'string' ? payload.id : '';
    if (!id) throw new Error('Folder ID is required.');
    dbService.deleteFolder(id);
    dbService.logActivity('Collection Deleted', null, 'Files moved back to root vault', 'info');
    return { ok: true };
  });
}

module.exports = registerFoldersIpc;
