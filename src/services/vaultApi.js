const api = () => {
  if (!window.privateVault) {
    throw new Error('PrivateVault Electron bridge is unavailable. Please run inside the Electron desktop app.');
  }
  return window.privateVault;
};

export const vaultApi = {
  windowControl: (action) => api().windowControl(action),
  getWindowState: () => api().getWindowState(),

  authStatus: () => api().authStatus(),
  setupVault: (password, displayName) => api().setupVault(password, displayName),
  unlockVault: (password) => api().unlockVault(password),
  recoverWithKey: (recoveryKey, newPassword) => api().recoverWithKey(recoveryKey, newPassword),
  changePassword: (currentPassword, newPassword) => api().changePassword(currentPassword, newPassword),
  verifyPassword: (password) => api().verifyPassword(password),
  lockVault: () => api().lockVault(),
  touchActivity: () => api().touchActivity(),

  getDashboardStats: () => api().getDashboardStats(),
  listFiles: (filters) => api().listFiles(filters),
  pickFiles: (opts) => api().pickFiles(opts),
  inspectPaths: (paths) => api().inspectPaths(paths),
  hideEncrypt: (payload) => api().hideEncrypt(payload),
  cancelBatch: () => api().cancelBatch(),
  hideConfirmRemove: (fileIds) => api().hideConfirmRemove(fileIds),
  hideKeepOriginals: (fileIds) => api().hideKeepOriginals(fileIds),
  pickRestoreDestination: () => api().pickRestoreDestination(),
  restoreFiles: (payload) => api().restoreFiles(payload),
  renameFile: (id, newName) => api().renameFile(id, newName),
  toggleFavorite: (id) => api().toggleFavorite(id),
  moveFilesToFolder: (fileIds, folderId) => api().moveFilesToFolder(fileIds, folderId),
  trashFiles: (fileIds) => api().trashFiles(fileIds),
  restoreFromTrash: (fileIds) => api().restoreFromTrash(fileIds),
  deletePermanent: (fileIds) => api().deletePermanent(fileIds),
  saveVideoMeta: (payload) => api().saveVideoMeta(payload),
  previewDocument: (id) => api().previewDocument(id),

  listFolders: () => api().listFolders(),
  createFolder: (name, color) => api().createFolder(name, color),
  renameFolder: (id, name) => api().renameFolder(id, name),
  deleteFolder: (id) => api().deleteFolder(id),

  getSettings: () => api().getSettings(),
  updateSettings: (payload) => api().updateSettings(payload),
  selectDefaultImportDir: () => api().selectDefaultImportDir(),
  createBackup: (password) => api().createBackup(password),
  restoreBackup: (password) => api().restoreBackup(password),
  changeVaultLocation: () => api().changeVaultLocation(),
  toggleHideVaultFolder: (hidden) => api().toggleHideVaultFolder(hidden),
  auditVaultStorage: () => api().auditVaultStorage(),

  getPathsForDroppedFiles: (files) => api().getPathsForDroppedFiles(files),
  onProgress: (cb) => api().onProgress(cb),
  onVaultLocked: (cb) => api().onVaultLocked(cb),
  onWindowMaximizedChange: (cb) => api().onWindowMaximizedChange(cb),
};
