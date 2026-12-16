const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('privateVault', {
  // Window controls
  windowControl: (action) => ipcRenderer.invoke('window:control', action),
  getWindowState: () => ipcRenderer.invoke('window:state'),

  // Auth & Vault Lifecycle
  authStatus: () => ipcRenderer.invoke('auth:status'),
  setupVault: (password, displayName) => ipcRenderer.invoke('auth:setup', { password, displayName }),
  unlockVault: (password) => ipcRenderer.invoke('auth:unlock', { password }),
  recoverWithKey: (recoveryKey, newPassword) => ipcRenderer.invoke('auth:recover', { recoveryKey, newPassword }),
  changePassword: (currentPassword, newPassword) =>
    ipcRenderer.invoke('auth:change-password', { currentPassword, newPassword }),
  verifyPassword: (password) => ipcRenderer.invoke('auth:verify-password', { password }),
  lockVault: () => ipcRenderer.invoke('auth:lock'),
  touchActivity: () => ipcRenderer.invoke('auth:touch'),

  // Dashboard & Files
  getDashboardStats: () => ipcRenderer.invoke('files:dashboard-stats'),
  listFiles: (filters) => ipcRenderer.invoke('files:list', filters),
  pickFiles: (opts) => ipcRenderer.invoke('files:pick-files', opts),
  inspectPaths: (paths) => ipcRenderer.invoke('files:inspect-paths', paths),
  hideEncrypt: (payload) => ipcRenderer.invoke('files:hide-encrypt', payload),
  cancelBatch: () => ipcRenderer.invoke('files:cancel-batch'),
  hideConfirmRemove: (fileIds) => ipcRenderer.invoke('files:hide-confirm-remove', { fileIds }),
  hideKeepOriginals: (fileIds) => ipcRenderer.invoke('files:hide-keep-originals', { fileIds }),
  pickRestoreDestination: () => ipcRenderer.invoke('files:pick-restore-destination'),
  restoreFiles: (payload) => ipcRenderer.invoke('files:restore', payload),
  renameFile: (id, newName) => ipcRenderer.invoke('files:rename', { id, newName }),
  toggleFavorite: (id) => ipcRenderer.invoke('files:toggle-favorite', { id }),
  moveFilesToFolder: (fileIds, folderId) => ipcRenderer.invoke('files:move-folder', { fileIds, folderId }),
  trashFiles: (fileIds) => ipcRenderer.invoke('files:trash', { fileIds }),
  restoreFromTrash: (fileIds) => ipcRenderer.invoke('files:restore-from-trash', { fileIds }),
  deletePermanent: (fileIds) => ipcRenderer.invoke('files:delete-permanent', { fileIds }),
  saveVideoMeta: (payload) => ipcRenderer.invoke('files:save-video-meta', payload),
  previewDocument: (id) => ipcRenderer.invoke('files:preview-document', { id }),

  // Folders / Collections
  listFolders: () => ipcRenderer.invoke('folders:list'),
  createFolder: (name, color) => ipcRenderer.invoke('folders:create', { name, color }),
  renameFolder: (id, name) => ipcRenderer.invoke('folders:rename', { id, name }),
  deleteFolder: (id) => ipcRenderer.invoke('folders:delete', { id }),

  // Settings & Backup
  getSettings: () => ipcRenderer.invoke('settings:get-all'),
  updateSettings: (payload) => ipcRenderer.invoke('settings:update', payload),
  selectDefaultImportDir: () => ipcRenderer.invoke('settings:select-default-import-dir'),
  createBackup: (password) => ipcRenderer.invoke('settings:create-backup', { password }),
  restoreBackup: (password) => ipcRenderer.invoke('settings:restore-backup', { password }),
  changeVaultLocation: () => ipcRenderer.invoke('settings:change-vault-location'),
  toggleHideVaultFolder: (hidden) => ipcRenderer.invoke('settings:toggle-hide-vault-folder', { hidden }),
  auditVaultStorage: () => ipcRenderer.invoke('settings:audit-vault-storage'),

  // Safe Drag & Drop path resolution (Electron webUtils)
  getPathsForDroppedFiles: (fileList) => {
    const out = [];
    for (const f of fileList) {
      try {
        const p = webUtils.getPathForFile(f);
        if (p) out.push(p);
      } catch {
        if (f?.path) out.push(f.path);
      }
    }
    return out;
  },

  // Events
  onProgress: (cb) => subscribe('files:progress', cb),
  onVaultLocked: (cb) => subscribe('vault:locked', cb),
  onWindowMaximizedChange: (cb) => subscribe('window:maximized', cb),
});
