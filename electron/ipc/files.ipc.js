const path = require('node:path');
const fs = require('node:fs');
const JSZip = require('jszip');
const { SUPPORTED_EXTENSIONS } = require('../services/file.service');

function registerFilesIpc({
  ipcMain,
  dialog,
  app,
  dbService,
  vaultService,
  fileService,
  thumbnailService,
  getMainWindow,
}) {
  ipcMain.handle('files:dashboard-stats', async () => {
    vaultService.getVaultKey();
    const stats = dbService.getDashboardStats();
    const settings = dbService.getAllSettings();
    const recentFiles = dbService.listFiles({ limit: 6 });
    const recentActivity = dbService.getRecentActivity(10);
    const availableDiskBytes = await vaultService.getAvailableDiskBytes(vaultService.vaultDir);

    return {
      stats,
      quotaBytes: Number(settings.vault_storage_quota_bytes || 25 * 1024 * 1024 * 1024),
      availableDiskBytes,
      recentFiles,
      recentActivity,
    };
  });

  ipcMain.handle('files:list', async (_event, filters = {}) => {
    vaultService.getVaultKey();
    return dbService.listFiles({
      fileType: typeof filters?.fileType === 'string' ? filters.fileType : 'all',
      folderId: typeof filters?.folderId === 'string' && filters.folderId ? filters.folderId : null,
      favoritesOnly: Boolean(filters?.favoritesOnly),
      includeTrashed: Boolean(filters?.includeTrashed),
      statuses: Array.isArray(filters?.statuses) ? filters.statuses : null,
      search: typeof filters?.search === 'string' ? filters.search : '',
      sortBy: typeof filters?.sortBy === 'string' ? filters.sortBy : 'newest',
      limit: filters?.limit ? Number(filters.limit) : null,
    });
  });

  ipcMain.handle('files:pick-files', async (_event, opts = {}) => {
    vaultService.getVaultKey();
    const defaultLoc = dbService.getSetting('default_import_location', '');
    const defaultPath = defaultLoc && fs.existsSync(defaultLoc) ? defaultLoc : app.getPath('pictures');
    const extsNoDot = SUPPORTED_EXTENSIONS.map((e) => e.slice(1));

    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: opts.foldersOnly ? 'Select Folders to Hide in PrivateVault' : 'Select Files to Encrypt & Hide',
      defaultPath,
      properties: opts.foldersOnly
        ? ['openDirectory', 'multiSelections']
        : ['openFile', 'multiSelections'],
      filters: opts.foldersOnly
        ? undefined
        : [
            { name: 'All Supported Vault Media & Docs', extensions: extsNoDot },
            { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] },
            { name: 'Videos', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm'] },
            { name: 'Documents', extensions: ['pdf', 'docx', 'xlsx', 'txt'] },
          ],
    });

    if (res.canceled || !res.filePaths.length) return [];
    return fileService.inspectCandidatePaths(res.filePaths);
  });

  let activeBatchController = null;

  ipcMain.handle('files:cancel-batch', async () => {
    if (activeBatchController) {
      activeBatchController.abort();
      return { ok: true, aborted: true };
    }
    return { ok: true, aborted: false };
  });

  ipcMain.handle('files:inspect-paths', async (_event, paths) => {
    vaultService.getVaultKey();
    if (!Array.isArray(paths)) return [];
    return fileService.inspectCandidatePaths(paths.slice(0, 25000));
  });

  ipcMain.handle('files:hide-encrypt', async (_event, payload) => {
    vaultService.getVaultKey();
    const items = Array.isArray(payload?.paths) ? payload.paths : [];
    const folderId = typeof payload?.folderId === 'string' && payload.folderId ? payload.folderId : null;
    const keepOriginal = Boolean(payload?.keepOriginal);

    if (!items.length) {
      throw new Error('No files selected.');
    }

    const win = getMainWindow();
    activeBatchController = new AbortController();
    try {
      return await fileService.hideBatch(items, {
        folderId,
        keepOriginal,
        concurrency: 4,
        signal: activeBatchController.signal,
        onBatchProgress: (progress) => {
          if (win && !win.isDestroyed()) {
            win.webContents.send('files:progress', progress);
          }
        },
      });
    } finally {
      activeBatchController = null;
    }
  });

  ipcMain.handle('files:hide-confirm-remove', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    const win = getMainWindow();
    return fileService.confirmRemoveOriginalSource(fileIds, {
      concurrency: 4,
      onBatchProgress: (progress) => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('files:progress', progress);
        }
      },
    });
  });

  ipcMain.handle('files:hide-keep-originals', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    return dbService.runTransaction(() => fileService.keepOriginalsAfterEncrypt(fileIds));
  });

  ipcMain.handle('files:pick-restore-destination', async () => {
    vaultService.getVaultKey();
    const res = await dialog.showOpenDialog(getMainWindow(), {
      title: 'Choose Restore Destination Folder',
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('files:restore', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    const destinationDir = typeof payload?.destinationDir === 'string' && payload.destinationDir ? payload.destinationDir : null;
    const removeFromVault = Boolean(payload?.removeFromVault);
    const overwritePolicy = ['ask', 'overwrite', 'rename', 'skip'].includes(payload?.overwritePolicy)
      ? payload.overwritePolicy
      : 'ask';

    const win = getMainWindow();
    activeBatchController = new AbortController();
    try {
      return await fileService.restoreBatch(fileIds, {
        destinationDir,
        removeFromVault,
        overwritePolicy,
        concurrency: 4,
        signal: activeBatchController.signal,
        onBatchProgress: (progress) => {
          if (win && !win.isDestroyed()) {
            win.webContents.send('files:progress', progress);
          }
        },
      });
    } finally {
      activeBatchController = null;
    }
  });

  ipcMain.handle('files:rename', async (_event, payload) => {
    vaultService.getVaultKey();
    const id = typeof payload?.id === 'string' ? payload.id : '';
    const newName = typeof payload?.newName === 'string' ? payload.newName.trim() : '';
    if (!id || !newName) throw new Error('File ID and new name are required.');
    dbService.renameFile(id, newName);
    dbService.logActivity('File Renamed', newName, 'Renamed inside vault', 'info');
    return dbService.getFileById(id);
  });

  ipcMain.handle('files:toggle-favorite', async (_event, payload) => {
    vaultService.getVaultKey();
    const id = typeof payload?.id === 'string' ? payload.id : '';
    if (!id) throw new Error('File ID is required.');
    dbService.toggleFavorite(id);
    return dbService.getFileById(id);
  });

  ipcMain.handle('files:move-folder', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    const folderId = typeof payload?.folderId === 'string' && payload.folderId ? payload.folderId : null;
    dbService.runTransaction(() => {
      for (const id of fileIds) {
        dbService.moveFileToFolder(id, folderId);
      }
    });
    return { ok: true };
  });

  ipcMain.handle('files:trash', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    const isBatch = fileIds.length > 5;
    dbService.runTransaction(() => {
      for (const id of fileIds) {
        const f = dbService.getFileById(id);
        dbService.moveToTrash(id);
        if (!isBatch && f) {
          dbService.logActivity('Moved to Trash', f.original_name, 'Moved to vault trash', 'info');
        }
      }
      if (isBatch) {
        dbService.logActivity('Batch Moved to Trash', `${fileIds.length} files`, 'Moved to vault trash', 'info');
      }
    });
    return { ok: true };
  });

  ipcMain.handle('files:restore-from-trash', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    const isBatch = fileIds.length > 5;
    dbService.runTransaction(() => {
      for (const id of fileIds) {
        const f = dbService.getFileById(id);
        dbService.restoreFromTrash(id);
        if (!isBatch && f) {
          dbService.logActivity('Restored from Trash', f.original_name, 'Returned to active vault', 'success');
        }
      }
      if (isBatch) {
        dbService.logActivity('Batch Restored from Trash', `${fileIds.length} files`, 'Returned to active vault', 'success');
      }
    });
    return { ok: true };
  });

  ipcMain.handle('files:delete-permanent', async (_event, payload) => {
    vaultService.getVaultKey();
    const fileIds = Array.isArray(payload?.fileIds) ? payload.fileIds : [];
    for (const id of fileIds) {
      await fileService.deletePermanently(id);
    }
    return { ok: true };
  });

  ipcMain.handle('files:save-video-meta', async (_event, payload) => {
    const vaultKey = vaultService.getVaultKey();
    const id = typeof payload?.id === 'string' ? payload.id : '';
    if (!id) return { ok: false };
    const extra = {};
    if (typeof payload.duration === 'number' && Number.isFinite(payload.duration)) {
      extra.duration = payload.duration;
    }
    if (typeof payload.width === 'number') extra.width = payload.width;
    if (typeof payload.height === 'number') extra.height = payload.height;

    if (typeof payload.thumbnailDataUrl === 'string' && payload.thumbnailDataUrl.startsWith('data:image/')) {
      const thumbPath = await thumbnailService.saveEncryptedThumbnailFromDataUrl(
        id,
        payload.thumbnailDataUrl,
        vaultKey
      );
      if (thumbPath) extra.thumbnail_path = thumbPath;
    }

    const file = dbService.getFileById(id);
    if (file) {
      dbService.updateFileStatus(id, file.status, extra);
    }
    return { ok: true };
  });

  /**
   * Safely preview TXT, DOCX, and XLSX documents by decrypting in main process memory
   * and returning structured text/paragraphs/sheets without writing plaintext to disk.
   */
  ipcMain.handle('files:preview-document', async (_event, payload) => {
    const id = typeof payload?.id === 'string' ? payload.id : '';
    if (!id) throw new Error('File ID is required.');
    const { file, buffer } = await fileService.decryptFileToBuffer(id);
    const ext = file.original_extension.toLowerCase();

    try {
      if (ext === '.txt') {
        return { kind: 'text', text: buffer.toString('utf8').slice(0, 500000), file };
      }

      if (ext === '.pdf') {
        return { kind: 'pdf', url: `pv-media://file/${file.id}`, file };
      }

      if (ext === '.docx') {
        const zip = await JSZip.loadAsync(buffer);
        const docXml = await zip.file('word/document.xml')?.async('string');
        if (!docXml) return { kind: 'text', text: 'Unable to parse DOCX XML content.', file };

        // Extract paragraphs cleanly from WordprocessingML
        const paragraphs = [];
        const pMatches = docXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || [];
        for (const p of pMatches) {
          const texts = [];
          const tRegex = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;
          let m;
          while ((m = tRegex.exec(p)) !== null) {
            texts.push(
              m[1]
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&apos;/g, "'")
            );
          }
          const line = texts.join('');
          if (line.trim()) paragraphs.push(line);
        }
        return { kind: 'docx', paragraphs, file };
      }

      if (ext === '.xlsx') {
        const zip = await JSZip.loadAsync(buffer);
        const sharedStringsXml = await zip.file('xl/sharedStrings.xml')?.async('string');
        const sharedStrings = [];
        if (sharedStringsXml) {
          const siMatches = sharedStringsXml.match(/<si>[\s\S]*?<\/si>/g) || [];
          for (const si of siMatches) {
            const tMatches = [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]);
            sharedStrings.push(tMatches.join(''));
          }
        }

        const sheetFiles = Object.keys(zip.files)
          .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
          .sort();

        const sheets = [];
        for (const sf of sheetFiles.slice(0, 5)) {
          const sheetXml = await zip.file(sf).async('string');
          const rows = [];
          const rowMatches = sheetXml.match(/<row[\s>][\s\S]*?<\/row>/g) || [];
          for (const rXml of rowMatches.slice(0, 200)) {
            const cells = [];
            const cellMatches = rXml.match(/<c[\s>][\s\S]*?<\/c>/g) || [];
            for (const cXml of cellMatches) {
              const typeMatch = cXml.match(/\bt="([^"]+)"/);
              const vMatch = cXml.match(/<v>([\s\S]*?)<\/v>/);
              const isMatch = cXml.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);
              let val = '';
              if (isMatch) {
                val = isMatch[1];
              } else if (vMatch) {
                if (typeMatch?.[1] === 's') {
                  val = sharedStrings[Number(vMatch[1])] ?? '';
                } else {
                  val = vMatch[1];
                }
              }
              cells.push(val);
            }
            rows.push(cells);
          }
          sheets.push({ name: path.basename(sf, '.xml'), rows });
        }

        return { kind: 'xlsx', sheets, file };
      }

      return { kind: 'unsupported', file };
    } finally {
      buffer.fill(0);
    }
  });
}

module.exports = registerFilesIpc;
