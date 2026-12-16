const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const encryption = require('./encryption.service');

const FORMAT_MAP = {
  // Images
  '.jpg': { type: 'image', mime: 'image/jpeg' },
  '.jpeg': { type: 'image', mime: 'image/jpeg' },
  '.png': { type: 'image', mime: 'image/png' },
  '.webp': { type: 'image', mime: 'image/webp' },
  '.gif': { type: 'image', mime: 'image/gif' },
  '.bmp': { type: 'image', mime: 'image/bmp' },
  // Videos
  '.mp4': { type: 'video', mime: 'video/mp4' },
  '.mkv': { type: 'video', mime: 'video/x-matroska' },
  '.mov': { type: 'video', mime: 'video/quicktime' },
  '.avi': { type: 'video', mime: 'video/x-msvideo' },
  '.webm': { type: 'video', mime: 'video/webm' },
  // Documents
  '.pdf': { type: 'document', mime: 'application/pdf' },
  '.docx': { type: 'document', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  '.xlsx': { type: 'document', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  '.txt': { type: 'document', mime: 'text/plain; charset=utf-8' },
};

const SUPPORTED_EXTENSIONS = Object.keys(FORMAT_MAP);

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'unnamed'));
  return base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'unnamed';
}

function classifyFile(filePath) {
  const ext = path.extname(String(filePath)).toLowerCase();
  return FORMAT_MAP[ext] ? { ext, ...FORMAT_MAP[ext] } : null;
}

async function moveFileAcrossVolumes(src, dest) {
  try {
    await fsp.rename(src, dest);
  } catch (err) {
    if (err.code === 'EXDEV') {
      await fsp.copyFile(src, dest);
      const srcHash = await encryption.computeFileSha256(src);
      const destHash = await encryption.computeFileSha256(dest);
      if (srcHash !== destHash) {
        await fsp.rm(dest, { force: true }).catch(() => {});
        throw new Error('Cross-drive verification failed during file move.');
      }
      await fsp.rm(src, { force: true });
    } else {
      throw err;
    }
  }
}

class FileService {
  constructor({ dbService, vaultService, thumbnailService }) {
    this.db = dbService;
    this.vault = vaultService;
    this.thumbnails = thumbnailService;
  }

  /**
   * Recursively collect supported files from a list of file or folder paths.
   */
  async inspectCandidatePaths(inputPaths) {
    const results = [];
    const seen = new Set();
    let scanned = 0;

    const walk = async (targetPath) => {
      if (!targetPath || typeof targetPath !== 'string') return;
      const resolved = path.resolve(targetPath);
      if (seen.has(resolved)) return;
      seen.add(resolved);

      let lstat;
      try {
        lstat = await fsp.lstat(resolved);
      } catch {
        return;
      }

      if (lstat.isSymbolicLink()) return; // Reject symlinks for path security
      if (lstat.isDirectory()) {
        const entries = await fsp.readdir(resolved, { withFileTypes: true });
        for (const entry of entries) {
          await walk(path.join(resolved, entry.name));
        }
        return;
      }

      if (!lstat.isFile()) return;
      const meta = classifyFile(resolved);
      if (!meta) return;

      results.push({
        path: resolved,
        name: path.basename(resolved),
        ext: meta.ext,
        fileType: meta.type,
        mimeType: meta.mime,
        size: lstat.size,
        parentDir: path.dirname(resolved),
      });

      scanned++;
      if (scanned % 200 === 0) {
        await new Promise((r) => setImmediate(r));
      }
    };

    for (const p of inputPaths || []) {
      await walk(p);
    }
    return results;
  }

  /**
   * Phase A of Hide / Import:
   * Validates, checks free disk space, streamingly encrypts to temp, verifies integrity,
   * atomically moves into vault, generates encrypted thumbnail, and saves SQLite metadata.
   * Never deletes the original source file here.
   */
  async encryptAndStageFile(
    sourcePath,
    { folderId = null, keepOriginal = false, onProgress = null, skipDiskCheck = false, skipActivityLog = false } = {}
  ) {
    const vaultKey = this.vault.getVaultKey();
    if (!sourcePath || typeof sourcePath !== 'string') {
      throw new Error('Invalid source file path.');
    }

    const resolvedSource = path.resolve(sourcePath);
    const lstat = await fsp.lstat(resolvedSource).catch(() => null);
    if (!lstat || lstat.isSymbolicLink() || !lstat.isFile()) {
      throw new Error(`Source file not accessible or is not a regular file: ${path.basename(resolvedSource)}`);
    }

    const classified = classifyFile(resolvedSource);
    if (!classified) {
      throw new Error(`Unsupported file format: ${path.extname(resolvedSource) || 'unknown'}`);
    }

    if (!skipDiskCheck) {
      // Check available disk storage (require source size + encryption overhead + 16 MB safety margin)
      const requiredBytes = lstat.size + 16 * 1024 * 1024;
      const availableBytes = await this.vault.getAvailableDiskBytes(this.vault.vaultDir);
      if (availableBytes < requiredBytes) {
        throw new Error(
          `Insufficient storage space. Required ~${Math.ceil(requiredBytes / (1024 * 1024))} MB, available ${Math.floor(availableBytes / (1024 * 1024))} MB.`
        );
      }
    }

    const fileId = crypto.randomUUID();
    const txId = crypto.randomUUID();
    const originalName = sanitizeFilename(path.basename(resolvedSource));
    const tempEncryptedPath = path.join(this.vault.encryptedDir, `${fileId}.pvlt.tmp`);
    const finalEncryptedPath = path.join(this.vault.encryptedDir, `${fileId}.pvlt`);

    // Create transaction journal & initial DB row
    this.db.createJournalEntry({
      id: txId,
      file_id: fileId,
      operation: 'HIDE',
      state: 'IMPORT_PENDING',
      source_path: resolvedSource,
      temp_path: tempEncryptedPath,
      target_path: finalEncryptedPath,
      expected_size: lstat.size,
      expected_sha256: null,
    });

    try {
      this.db.updateJournalState(txId, 'ENCRYPTING');

      const encResult = await encryption.encryptFileStream(
        resolvedSource,
        tempEncryptedPath,
        vaultKey,
        fileId,
        onProgress
      );

      // Verify the temporary encrypted output before committing
      await encryption.verifyEncryptedFileIntegrity(tempEncryptedPath, vaultKey, fileId, {
        baseIV: encResult.baseIV,
        fileSize: encResult.fileSize,
        authTag: encResult.authTag,
      });

      // Atomically move verified encrypted file into vault
      await fsp.rename(tempEncryptedPath, finalEncryptedPath);

      // Generate encrypted thumbnail for images if available
      let thumbnailPath = null;
      let width = 0;
      let height = 0;
      if (classified.type === 'image' && this.thumbnails) {
        const thumbRes = await this.thumbnails.createEncryptedImageThumbnail(
          resolvedSource,
          fileId,
          vaultKey
        );
        if (thumbRes) {
          thumbnailPath = thumbRes.thumbnailPath;
          width = thumbRes.width || 0;
          height = thumbRes.height || 0;
        }
      }

      const initialCommittedStatus = keepOriginal ? 'ENCRYPTED' : 'SOURCE_REMOVAL_PENDING';

      this.db.insertVaultFile({
        id: fileId,
        original_name: originalName,
        original_extension: classified.ext,
        original_path: resolvedSource,
        encrypted_path: finalEncryptedPath,
        mime_type: classified.mime,
        file_size: encResult.fileSize,
        encrypted_size: encResult.encryptedSize,
        file_type: classified.type,
        sha256_checksum: encResult.sha256,
        encryption_algorithm: encResult.algorithm,
        encryption_iv: encResult.baseIV,
        authentication_tag: encResult.authTag,
        folder_id: folderId || null,
        is_favorite: 0,
        duration: 0,
        width,
        height,
        thumbnail_path: thumbnailPath,
        status: initialCommittedStatus,
        source_removed: 0,
        hidden_at: keepOriginal ? new Date().toISOString() : null,
      });

      this.db.updateJournalState(txId, keepOriginal ? 'COMPLETED' : 'AWAITING_CONFIRMATION');
      if (!skipActivityLog) {
        this.db.logActivity(
          keepOriginal ? 'File Encrypted' : 'File Staged for Hide',
          originalName,
          `${classified.type.toUpperCase()} encrypted with AES-256-GCM`,
          'success'
        );
      }

      return this.db.getFileById(fileId);
    } catch (err) {
      // Clean up temporary or incomplete encrypted files; original source file is NEVER touched
      await fsp.rm(tempEncryptedPath, { force: true }).catch(() => {});
      await fsp.rm(finalEncryptedPath, { force: true }).catch(() => {});
      this.db.updateJournalState(txId, 'FAILED', err.message);
      throw err;
    }
  }

  /**
   * High-throughput batch Hide / Import for 1,000+ images/files using controlled worker concurrency (4).
   */
  async hideBatch(
    paths,
    { folderId = null, keepOriginal = false, concurrency = 4, signal = null, onBatchProgress = null } = {}
  ) {
    this.vault.getVaultKey();
    const uniquePaths = [...new Set((paths || []).filter((p) => typeof p === 'string' && p.length > 0))];
    if (!uniquePaths.length) return { succeeded: [], failed: [], canceled: false };

    // Upfront total batch disk-space check
    let totalBytes = 0;
    for (const p of uniquePaths) {
      try {
        const st = await fsp.lstat(path.resolve(p));
        if (st.isFile()) totalBytes += st.size;
      } catch {
        // individual file errors handled per item
      }
    }
    const availableBytes = await this.vault.getAvailableDiskBytes(this.vault.vaultDir);
    const requiredBytes = totalBytes + Math.min(uniquePaths.length, 64) * 64 * 1024 + 16 * 1024 * 1024;
    if (availableBytes < requiredBytes) {
      throw new Error(
        `Insufficient storage space for batch. Required ~${Math.ceil(requiredBytes / (1024 * 1024))} MB, available ${Math.floor(availableBytes / (1024 * 1024))} MB.`
      );
    }

    const succeeded = [];
    const failed = [];
    const isLargeBatch = uniquePaths.length > 5;
    let completed = 0;
    let cursor = 0;
    let lastEmitAt = 0;

    const emitProgress = (fileName, force = false) => {
      if (!onBatchProgress) return;
      const now = Date.now();
      if (!force && now - lastEmitAt < 65) return;
      lastEmitAt = now;
      onBatchProgress({
        operation: 'hide',
        index: Math.max(0, completed - 1),
        completed,
        totalCount: uniquePaths.length,
        fileName,
        percent: Math.round((completed / uniquePaths.length) * 100),
        succeededCount: succeeded.length,
        failedCount: failed.length,
      });
    };

    const worker = async () => {
      while (true) {
        if (signal?.aborted) return;
        const idx = cursor++;
        if (idx >= uniquePaths.length) return;
        const srcPath = uniquePaths[idx];
        const baseName = path.basename(srcPath);
        try {
          const rec = await this.encryptAndStageFile(srcPath, {
            folderId,
            keepOriginal,
            skipDiskCheck: true,
            skipActivityLog: isLargeBatch,
          });
          succeeded.push(rec);
        } catch (err) {
          failed.push({ path: srcPath, fileName: baseName, error: err.message });
        }
        completed++;
        emitProgress(baseName, completed === uniquePaths.length);
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, uniquePaths.length) }, () => worker());
    await Promise.all(workers);

    if (isLargeBatch && succeeded.length > 0) {
      this.db.logActivity(
        keepOriginal ? 'Batch Import Completed' : 'Batch Staged for Hide',
        `${succeeded.length} files`,
        `${succeeded.length} encrypted (${failed.length} failed)`,
        failed.length ? 'warning' : 'success'
      );
    }

    return { succeeded, failed, canceled: Boolean(signal?.aborted) };
  }

  /**
   * Phase B of Hide:
   * Only executed after explicit user confirmation!
   * Verifies the vault copy + DB record exist and pass GCM verification before deleting original source.
   */
  async confirmRemoveOriginalSource(fileIds, { concurrency = 4, onBatchProgress = null } = {}) {
    const vaultKey = this.vault.getVaultKey();
    const results = [];
    const isLargeBatch = fileIds.length > 5;
    let completed = 0;
    let cursor = 0;
    let lastEmitAt = 0;

    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= fileIds.length) return;
        const fileId = fileIds[idx];
        const file = this.db.getFileById(fileId);
        if (!file) {
          results.push({ fileId, ok: false, error: 'Vault record not found.' });
          completed++;
          continue;
        }

        const txId = crypto.randomUUID();
        this.db.createJournalEntry({
          id: txId,
          file_id: fileId,
          operation: 'SOURCE_REMOVE',
          state: 'VERIFYING_VAULT_COPY',
          source_path: file.original_path,
          temp_path: null,
          target_path: file.encrypted_path,
          expected_size: file.file_size,
          expected_sha256: file.sha256_checksum,
        });

        try {
          await encryption.verifyEncryptedFileIntegrity(file.encrypted_path, vaultKey, file.id, {
            baseIV: file.encryption_iv,
            fileSize: file.file_size,
            authTag: file.authentication_tag,
          });

          if (fs.existsSync(file.original_path)) {
            await fsp.unlink(file.original_path);
          }
          if (fs.existsSync(file.original_path)) {
            throw new Error('Source file still exists after unlink attempt.');
          }

          this.db.updateFileStatus(fileId, 'HIDDEN', {
            source_removed: true,
            hidden_at: new Date().toISOString(),
          });
          this.db.updateJournalState(txId, 'COMPLETED');
          if (!isLargeBatch) {
            this.db.logActivity('File Hidden', file.original_name, 'Original removed after GCM verification', 'success');
          }
          results.push({ fileId, ok: true, status: 'HIDDEN', file: this.db.getFileById(fileId) });
        } catch (err) {
          this.db.updateFileStatus(fileId, 'SOURCE_REMOVAL_PENDING', { source_removed: false });
          this.db.updateJournalState(txId, 'FAILED', err.message);
          if (!isLargeBatch) {
            this.db.logActivity(
              'Source Removal Failed',
              file.original_name,
              'Vault copy is safe; original file could not be removed: ' + err.message,
              'warning'
            );
          }
          results.push({
            fileId,
            ok: false,
            sourceStillExists: fs.existsSync(file.original_path),
            error: err.message,
          });
        }

        completed++;
        if (onBatchProgress) {
          const now = Date.now();
          if (completed === fileIds.length || now - lastEmitAt >= 65) {
            lastEmitAt = now;
            onBatchProgress({
              operation: 'remove-source',
              completed,
              totalCount: fileIds.length,
              percent: Math.round((completed / fileIds.length) * 100),
              fileName: file.original_name,
            });
          }
        }
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, Math.max(1, fileIds.length)) }, () => worker());
    await Promise.all(workers);

    if (isLargeBatch) {
      const okCount = results.filter((r) => r.ok).length;
      const failCount = results.length - okCount;
      this.db.logActivity(
        'Batch Hide Completed',
        `${okCount} files hidden`,
        `${okCount} originals removed after GCM verification (${failCount} failed)`,
        failCount ? 'warning' : 'success'
      );
    }

    return results;
  }

  /**
   * If user decides to keep original files after encrypting, transition status to ENCRYPTED.
   */
  keepOriginalsAfterEncrypt(fileIds) {
    for (const fileId of fileIds) {
      const file = this.db.getFileById(fileId);
      if (file && file.status === 'SOURCE_REMOVAL_PENDING') {
        this.db.updateFileStatus(fileId, 'ENCRYPTED', {
          source_removed: false,
          hidden_at: new Date().toISOString(),
        });
      }
    }
    return { ok: true };
  }

  /**
   * Unhide / Restore Workflow:
   * 1. Authenticate (vault unlocked)
   * 2. Check destination & filename conflicts
   * 3. Decrypt to temp & verify GCM tags + size + SHA-256
   * 4. Atomically move to destination
   * 5. Update SQLite & optionally remove from vault
   */
  async restoreFile(
    fileId,
    {
      destinationDir = null,
      removeFromVault = false,
      overwritePolicy = 'ask',
      onProgress = null,
      skipDiskCheck = false,
      skipActivityLog = false,
      reservedDestPaths = null,
    } = {}
  ) {
    const vaultKey = this.vault.getVaultKey();
    const file = this.db.getFileById(fileId);
    if (!file) {
      throw new Error('File not found in vault.');
    }
    if (!fs.existsSync(file.encrypted_path)) {
      throw new Error('Encrypted vault file is missing from disk.');
    }

    const targetDir = destinationDir ? path.resolve(destinationDir) : path.dirname(file.original_path);
    await fsp.mkdir(targetDir, { recursive: true });

    if (!skipDiskCheck) {
      const availableBytes = await this.vault.getAvailableDiskBytes(targetDir);
      if (availableBytes < file.file_size + 8 * 1024 * 1024) {
        throw new Error('Insufficient disk space at destination folder.');
      }
    }

    let finalDestPath = path.join(targetDir, sanitizeFilename(file.original_name));
    const existsOrReserved = (p) => fs.existsSync(p) || (reservedDestPaths && reservedDestPaths.has(p));

    if (existsOrReserved(finalDestPath)) {
      if (overwritePolicy === 'ask') {
        return {
          ok: false,
          conflict: true,
          fileId,
          fileName: file.original_name,
          existingPath: finalDestPath,
        };
      }
      if (overwritePolicy === 'skip') {
        return {
          ok: false,
          skipped: true,
          fileId,
          fileName: file.original_name,
          existingPath: finalDestPath,
        };
      }
      if (overwritePolicy === 'rename') {
        const parsed = path.parse(finalDestPath);
        let counter = 1;
        while (existsOrReserved(finalDestPath)) {
          finalDestPath = path.join(targetDir, `${parsed.name} (${counter})${parsed.ext}`);
          counter++;
        }
      }
    }
    if (reservedDestPaths) reservedDestPaths.add(finalDestPath);

    const previousStatus = file.status;
    const txId = crypto.randomUUID();
    const tempPlainPath = path.join(this.vault.tempDir, `restore_${file.id}_${Date.now()}.tmp`);

    this.db.createJournalEntry({
      id: txId,
      file_id: fileId,
      operation: 'RESTORE',
      state: 'RESTORE_PENDING',
      source_path: file.encrypted_path,
      temp_path: tempPlainPath,
      target_path: finalDestPath,
      expected_size: file.file_size,
      expected_sha256: file.sha256_checksum,
    });

    try {
      this.db.updateFileStatus(fileId, 'RESTORING');
      this.db.updateJournalState(txId, 'RESTORING');

      const decResult = await encryption.decryptFileStream(
        file.encrypted_path,
        tempPlainPath,
        vaultKey,
        file.id,
        {
          baseIV: file.encryption_iv,
          fileSize: file.file_size,
          authTag: file.authentication_tag,
          sha256: file.sha256_checksum,
        },
        onProgress
      );

      if (decResult.fileSize !== file.file_size || decResult.sha256 !== file.sha256_checksum) {
        throw new Error('Restored file verification failed.');
      }

      // Atomically place verified plaintext file at final destination
      if (overwritePolicy === 'overwrite' && fs.existsSync(finalDestPath)) {
        await fsp.rm(finalDestPath, { force: true });
      }
      await moveFileAcrossVolumes(tempPlainPath, finalDestPath);

      const nowIso = new Date().toISOString();
      if (removeFromVault) {
        await fsp.rm(file.encrypted_path, { force: true }).catch(() => {});
        if (file.thumbnail_path) {
          await fsp.rm(file.thumbnail_path, { force: true }).catch(() => {});
        }
        this.db.updateFileStatus(fileId, 'RESTORED', {
          restored_at: nowIso,
          thumbnail_path: null,
        });
      } else {
        this.db.updateFileStatus(fileId, previousStatus === 'RESTORING' ? 'HIDDEN' : previousStatus, {
          restored_at: nowIso,
        });
      }

      this.db.updateJournalState(txId, 'COMPLETED');
      if (!skipActivityLog) {
        this.db.logActivity(
          'File Restored',
          file.original_name,
          removeFromVault ? `Restored to ${targetDir} and removed from vault` : `Exported copy to ${targetDir}`,
          'success'
        );
      }

      return {
        ok: true,
        fileId,
        restoredPath: finalDestPath,
        removedFromVault: removeFromVault,
      };
    } catch (err) {
      // Preserve encrypted vault copy; remove incomplete temporary plaintext
      await fsp.rm(tempPlainPath, { force: true }).catch(() => {});
      this.db.updateFileStatus(fileId, previousStatus);
      this.db.updateJournalState(txId, 'FAILED', err.message);
      if (!skipActivityLog) {
        this.db.logActivity('Restore Failed', file.original_name, err.message, 'error');
      }
      throw err;
    }
  }

  /**
   * High-throughput batch Unhide / Export for 1,000+ images/files using controlled worker concurrency (4).
   */
  async restoreBatch(
    fileIds,
    {
      destinationDir = null,
      removeFromVault = false,
      overwritePolicy = 'ask',
      concurrency = 4,
      signal = null,
      onBatchProgress = null,
    } = {}
  ) {
    this.vault.getVaultKey();
    const uniqueIds = [...new Set((fileIds || []).filter((id) => typeof id === 'string' && id.length > 0))];
    if (!uniqueIds.length) return { restored: [], conflicts: [], skipped: [], failed: [], canceled: false };

    // Upfront batch disk space check when exporting to a target directory
    let totalPlainBytes = 0;
    for (const id of uniqueIds) {
      const f = this.db.getFileById(id);
      if (f) totalPlainBytes += Number(f.file_size || 0);
    }
    const checkDir = destinationDir ? path.resolve(destinationDir) : this.vault.vaultDir;
    await fsp.mkdir(checkDir, { recursive: true });
    const availableBytes = await this.vault.getAvailableDiskBytes(checkDir);
    if (availableBytes < totalPlainBytes + 16 * 1024 * 1024) {
      throw new Error('Insufficient disk space at destination folder for batch export.');
    }

    const restored = [];
    const conflicts = [];
    const skipped = [];
    const failed = [];
    const reservedDestPaths = new Set();
    const isLargeBatch = uniqueIds.length > 5;
    let completed = 0;
    let cursor = 0;
    let lastEmitAt = 0;

    const emitProgress = (fileId, force = false) => {
      if (!onBatchProgress) return;
      const now = Date.now();
      if (!force && now - lastEmitAt < 65) return;
      lastEmitAt = now;
      onBatchProgress({
        operation: 'restore',
        index: Math.max(0, completed - 1),
        completed,
        totalCount: uniqueIds.length,
        fileId,
        percent: Math.round((completed / uniqueIds.length) * 100),
        restoredCount: restored.length,
        conflictCount: conflicts.length,
        failedCount: failed.length,
      });
    };

    const worker = async () => {
      while (true) {
        if (signal?.aborted) return;
        const idx = cursor++;
        if (idx >= uniqueIds.length) return;
        const fileId = uniqueIds[idx];
        try {
          const res = await this.restoreFile(fileId, {
            destinationDir,
            removeFromVault,
            overwritePolicy,
            skipDiskCheck: true,
            skipActivityLog: isLargeBatch,
            reservedDestPaths,
          });
          if (res.conflict) conflicts.push(res);
          else if (res.skipped) skipped.push(res);
          else restored.push(res);
        } catch (err) {
          failed.push({ fileId, error: err.message });
        }
        completed++;
        emitProgress(fileId, completed === uniqueIds.length);
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, uniqueIds.length) }, () => worker());
    await Promise.all(workers);

    if (isLargeBatch && restored.length > 0) {
      this.db.logActivity(
        'Batch Export Completed',
        `${restored.length} files restored`,
        `${restored.length} exported (${conflicts.length} conflicts, ${failed.length} failed)`,
        failed.length ? 'warning' : 'success'
      );
    }

    return {
      restored,
      conflicts,
      skipped,
      failed,
      canceled: Boolean(signal?.aborted),
    };
  }

  /**
   * Decrypt a small file or preview payload in memory (used for images, thumbnails, text/docx/xlsx previews).
   */
  async decryptFileToBuffer(fileId) {
    const vaultKey = this.vault.getVaultKey();
    const file = this.db.getFileById(fileId);
    if (!file) throw new Error('File not found.');
    if (!fs.existsSync(file.encrypted_path)) throw new Error('Encrypted file missing.');

    const { buffer } = await encryption.decryptByteRange(
      file.encrypted_path,
      vaultKey,
      file.id,
      0,
      Math.max(0, file.file_size - 1)
    );
    return { file, buffer };
  }

  /**
   * Permanently delete a trashed file (removes encrypted blob, thumbnail, and SQLite row).
   */
  async deletePermanently(fileId) {
    this.vault.getVaultKey(); // Require unlocked vault
    const file = this.db.getFileById(fileId);
    if (!file) throw new Error('File not found.');

    if (file.encrypted_path && fs.existsSync(file.encrypted_path)) {
      await fsp.rm(file.encrypted_path, { force: true });
    }
    if (file.thumbnail_path && fs.existsSync(file.thumbnail_path)) {
      await fsp.rm(file.thumbnail_path, { force: true });
    }
    this.db.deleteFileRecordPermanently(fileId);
    this.db.logActivity('Permanently Deleted', file.original_name, 'Removed encrypted file from vault', 'info');
    return { ok: true };
  }
}

module.exports = {
  FileService,
  FORMAT_MAP,
  SUPPORTED_EXTENSIONS,
  classifyFile,
  sanitizeFilename,
};
