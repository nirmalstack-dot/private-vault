const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const encryption = require('./encryption.service');

class VaultService {
  constructor({ dbService, vaultDir, tempDir, safeStorage = null, configPath = null }) {
    this.db = dbService;
    this.vaultDir = path.resolve(vaultDir);
    this.encryptedDir = path.join(this.vaultDir, 'encrypted');
    this.thumbsDir = path.join(this.vaultDir, 'thumbnails');
    this.tempDir = tempDir;
    this.safeStorage = safeStorage;
    this.configPath = configPath;
    this.vaultKey = null;
    this.lastActivityAt = Date.now();
    this.autoLockTimer = null;
    this.onLockCallbacks = new Set();
  }

  async init() {
    await fsp.mkdir(this.vaultDir, { recursive: true });
    await fsp.mkdir(this.encryptedDir, { recursive: true });
    await fsp.mkdir(this.thumbsDir, { recursive: true });
    await fsp.mkdir(this.tempDir, { recursive: true });

    const hideFolder = this.db.getSetting('hide_vault_folder', 'false') === 'true';
    await this.setVaultFolderHidden(hideFolder).catch(() => {});

    // Clean any leftover temp decrypted files from a previous crash
    await this.wipeTempDirectory();
  }

  onLock(cb) {
    this.onLockCallbacks.add(cb);
    return () => this.onLockCallbacks.delete(cb);
  }

  touchActivity() {
    this.lastActivityAt = Date.now();
  }

  isSetup() {
    return this.db.hasUser();
  }

  isUnlocked() {
    return Buffer.isBuffer(this.vaultKey) && this.vaultKey.length === 32;
  }

  getVaultKey() {
    if (!this.isUnlocked()) {
      throw new Error('Vault is locked. Please unlock with your master password.');
    }
    this.touchActivity();
    return this.vaultKey;
  }

  getAuthStatus() {
    const user = this.db.getUser();
    const settings = this.db.getAllSettings();
    return {
      isSetup: Boolean(user),
      isUnlocked: this.isUnlocked(),
      displayName: user?.display_name || settings.user_name || 'Vault Owner',
      autoLockMinutes: Number(settings.auto_lock_minutes || 5),
      safeStorageAvailable: Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable()),
    };
  }

  async setupVault(masterPassword, displayName = 'Vault Owner') {
    if (this.isSetup()) {
      throw new Error('Vault is already initialized.');
    }
    if (!masterPassword || String(masterPassword).length < 8) {
      throw new Error('Master password must be at least 8 characters long.');
    }

    const { vaultKey, recoveryKey, dbRecord } = await encryption.createVaultCredentials(masterPassword);
    this.db.createUser({ ...dbRecord, display_name: displayName });
    this.db.setSetting('user_name', displayName);
    const initials = displayName
      .trim()
      .split(/\s+/)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 2) || 'PV';
    this.db.setSetting('user_initials', initials);

    this.vaultKey = vaultKey;
    this.touchActivity();
    this.startAutoLockMonitor();
    this.db.logActivity('Vault Created', null, 'AES-256-GCM encrypted vault initialized', 'success');

    return {
      ok: true,
      recoveryKey,
      status: this.getAuthStatus(),
    };
  }

  async unlockVault(masterPassword) {
    const user = this.db.getUser();
    if (!user) {
      throw new Error('Vault has not been initialized yet.');
    }
    if (!masterPassword || typeof masterPassword !== 'string') {
      throw new Error('Please enter your master password.');
    }

    const { ok, vaultKey } = await encryption.unlockWithPassword(masterPassword, user);
    if (!ok || !vaultKey) {
      this.db.logActivity('Failed Unlock Attempt', null, 'Invalid master password entered', 'warning');
      return { ok: false, error: 'Incorrect master password. Please try again.' };
    }

    this.vaultKey = vaultKey;
    this.touchActivity();
    this.startAutoLockMonitor();

    // Run crash recovery check on unlock
    const recoveryReport = await this.recoverInterruptedTransactions();
    this.db.logActivity('Vault Unlocked', null, 'Session authenticated', 'success');

    return {
      ok: true,
      status: this.getAuthStatus(),
      recoveryReport,
    };
  }

  async recoverWithKey(recoveryKeyInput, newPassword) {
    const user = this.db.getUser();
    if (!user) throw new Error('Vault has not been initialized.');
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New master password must be at least 8 characters long.');
    }

    const { ok, vaultKey } = await encryption.unlockWithRecoveryKey(recoveryKeyInput, user);
    if (!ok || !vaultKey) {
      return { ok: false, error: 'Invalid recovery key.' };
    }

    const newCreds = await encryption.rewrapVaultKeyForNewPassword(vaultKey, newPassword);
    this.db.updateUserCredentials(user.id, newCreds);
    this.vaultKey = vaultKey;
    this.touchActivity();
    this.startAutoLockMonitor();
    this.db.logActivity('Password Recovered', null, 'Master password reset via recovery key', 'success');

    return { ok: true, status: this.getAuthStatus() };
  }

  async changePassword(currentPassword, newPassword) {
    if (!this.isUnlocked()) {
      throw new Error('Unlock the vault before changing the master password.');
    }
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New master password must be at least 8 characters long.');
    }

    const user = this.db.getUser();
    const check = await encryption.unlockWithPassword(currentPassword, user);
    if (!check.ok || !check.vaultKey) {
      return { ok: false, error: 'Current master password is incorrect.' };
    }

    try {
      const newCreds = await encryption.rewrapVaultKeyForNewPassword(check.vaultKey, newPassword);
      this.db.updateUserCredentials(user.id, newCreds);
      this.db.logActivity('Password Changed', null, 'Master key re-wrapped with fresh salt', 'success');
      return { ok: true };
    } finally {
      encryption.zeroize(check.vaultKey);
    }
  }

  async verifyCurrentPassword(password) {
    const user = this.db.getUser();
    if (!user) return false;
    const check = await encryption.unlockWithPassword(password, user);
    if (check.vaultKey) encryption.zeroize(check.vaultKey);
    return check.ok;
  }

  async lockVault(reason = 'manual') {
    if (this.autoLockTimer) {
      clearInterval(this.autoLockTimer);
      this.autoLockTimer = null;
    }

    if (Buffer.isBuffer(this.vaultKey)) {
      encryption.zeroize(this.vaultKey);
      this.vaultKey = null;
    }

    await this.wipeTempDirectory();

    if (this.db.db) {
      this.db.logActivity(
        'Vault Locked',
        null,
        reason === 'inactivity' ? 'Locked automatically due to inactivity' : 'Locked by user',
        'info'
      );
    }

    for (const cb of this.onLockCallbacks) {
      try {
        cb(reason);
      } catch {
        // Ignore listener errors during lock
      }
    }

    return { ok: true, isUnlocked: false };
  }

  startAutoLockMonitor() {
    if (this.autoLockTimer) {
      clearInterval(this.autoLockTimer);
    }
    this.autoLockTimer = setInterval(() => {
      if (!this.isUnlocked()) return;
      const mins = Number(this.db.getSetting('auto_lock_minutes', '5'));
      if (mins <= 0) return; // 0 = Never auto-lock
      const elapsedMs = Date.now() - this.lastActivityAt;
      if (elapsedMs >= mins * 60 * 1000) {
        this.lockVault('inactivity').catch(() => {});
      }
    }, 10000);
    if (this.autoLockTimer.unref) this.autoLockTimer.unref();
  }

  async wipeTempDirectory() {
    try {
      if (!fs.existsSync(this.tempDir)) return;
      const entries = await fsp.readdir(this.tempDir);
      for (const entry of entries) {
        const full = path.join(this.tempDir, entry);
        await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
      }
    } catch {
      // Best effort cleanup
    }
  }

  async getAvailableDiskBytes(targetPath = this.vaultDir) {
    try {
      const stats = await fsp.statfs(targetPath);
      return Number(stats.bavail) * Number(stats.bsize);
    } catch {
      return Number.MAX_SAFE_INTEGER;
    }
  }

  /**
   * Recover from interrupted HIDE or RESTORE transactions after an unexpected crash.
   * Ensures original user files are preserved and orphan temporary files are cleaned up.
   */
  async recoverInterruptedTransactions() {
    const entries = this.db.getIncompleteJournalEntries();
    const recovered = [];

    for (const tx of entries) {
      try {
        if (tx.operation === 'HIDE') {
          // If temp file exists, clean it up; if target encrypted file was never verified/committed, mark FAILED
          if (tx.temp_path && fs.existsSync(tx.temp_path)) {
            await fsp.rm(tx.temp_path, { force: true }).catch(() => {});
          }
          const fileRec = this.db.getFileById(tx.file_id);
          if (fileRec && ['IMPORT_PENDING', 'ENCRYPTING'].includes(fileRec.status)) {
            if (fileRec.encrypted_path && fs.existsSync(fileRec.encrypted_path)) {
              await fsp.rm(fileRec.encrypted_path, { force: true }).catch(() => {});
            }
            this.db.updateFileStatus(tx.file_id, 'FAILED');
          }
          this.db.updateJournalState(tx.id, 'ROLLED_BACK', 'Recovered from interrupted hide operation; original file preserved.');
          recovered.push({ id: tx.id, operation: 'HIDE', action: 'rolled_back' });
        } else if (tx.operation === 'RESTORE') {
          if (tx.temp_path && fs.existsSync(tx.temp_path)) {
            await fsp.rm(tx.temp_path, { force: true }).catch(() => {});
          }
          const fileRec = this.db.getFileById(tx.file_id);
          if (fileRec && ['RESTORE_PENDING', 'RESTORING'].includes(fileRec.status)) {
            // Encrypted vault copy is intact; restore status back to HIDDEN
            this.db.updateFileStatus(tx.file_id, 'HIDDEN');
          }
          this.db.updateJournalState(tx.id, 'ROLLED_BACK', 'Recovered from interrupted restore operation; encrypted vault copy intact.');
          recovered.push({ id: tx.id, operation: 'RESTORE', action: 'rolled_back' });
        } else if (tx.operation === 'SOURCE_REMOVE') {
          this.db.updateJournalState(tx.id, 'FAILED', 'Interrupted during source removal.');
          recovered.push({ id: tx.id, operation: 'SOURCE_REMOVE', action: 'flagged' });
        }
      } catch (err) {
        this.db.updateJournalState(tx.id, 'FAILED', err.message);
      }
    }

    if (recovered.length > 0) {
      this.db.logActivity(
        'Crash Recovery Completed',
        null,
        `Safely recovered ${recovered.length} interrupted transaction(s)`,
        'info'
      );
    }

    return recovered;
  }

  /**
   * Secondary Windows Explorer privacy attribute (+h / -h) on the vault-storage folder.
   * Primary protection is always AES-256-GCM encryption; this simply hides the folder from casual browsing.
   */
  async setVaultFolderHidden(hidden) {
    if (process.platform !== 'win32') return { ok: true, supported: false };
    if (!fs.existsSync(this.vaultDir)) {
      await fsp.mkdir(this.vaultDir, { recursive: true });
    }
    const flag = hidden ? '+h' : '-h';
    await new Promise((resolve) => {
      execFile('attrib.exe', [flag, this.vaultDir], { windowsHide: true }, () => resolve());
    });
    this.db.setSetting('hide_vault_folder', hidden ? 'true' : 'false');
    return { ok: true, hidden: Boolean(hidden) };
  }

  /**
   * Safely migrate all encrypted images, videos, documents, and thumbnails to a new Vault Storage Location.
   */
  async migrateVaultStorage(newBaseDir, thumbnailService = null) {
    this.getVaultKey(); // Require unlocked vault
    if (!newBaseDir || typeof newBaseDir !== 'string') {
      throw new Error('Invalid destination vault directory.');
    }

    const resolvedNew = path.resolve(newBaseDir);
    const resolvedOld = path.resolve(this.vaultDir);

    if (resolvedNew.toLowerCase() === resolvedOld.toLowerCase()) {
      return { ok: true, migratedCount: 0, vaultDir: resolvedOld };
    }
    if (resolvedNew.toLowerCase().startsWith(resolvedOld.toLowerCase() + path.sep)) {
      throw new Error('New vault location cannot be inside the current vault directory.');
    }

    const newEncryptedDir = path.join(resolvedNew, 'encrypted');
    const newThumbsDir = path.join(resolvedNew, 'thumbnails');
    await fsp.mkdir(newEncryptedDir, { recursive: true });
    await fsp.mkdir(newThumbsDir, { recursive: true });

    const allFiles = [
      ...this.db.listFiles({ includeRestored: true }),
      ...this.db.listFiles({ includeTrashed: true }),
    ];

    let totalRequired = 32 * 1024 * 1024;
    for (const f of allFiles) {
      totalRequired += Number(f.encrypted_size || f.file_size || 0);
    }
    const avail = await this.getAvailableDiskBytes(resolvedNew);
    if (avail < totalRequired) {
      throw new Error('Insufficient disk space at the selected Vault Storage Location.');
    }

    const copiedTargets = [];
    const oldFilesToRemove = [];
    const dbUpdates = [];

    try {
      for (const file of allFiles) {
        if (file.status === 'RESTORED') continue;
        let nextEncPath = file.encrypted_path;
        let nextThumbPath = file.thumbnail_path;

        if (file.encrypted_path && fs.existsSync(file.encrypted_path)) {
          const encBase = path.basename(file.encrypted_path);
          nextEncPath = path.join(newEncryptedDir, encBase);
          await fsp.copyFile(file.encrypted_path, nextEncPath);
          const srcStat = await fsp.stat(file.encrypted_path);
          const dstStat = await fsp.stat(nextEncPath);
          if (srcStat.size !== dstStat.size) {
            throw new Error(`Migration size verification failed for ${file.original_name}`);
          }
          copiedTargets.push(nextEncPath);
          oldFilesToRemove.push(file.encrypted_path);
        }

        if (file.thumbnail_path && fs.existsSync(file.thumbnail_path)) {
          const tBase = path.basename(file.thumbnail_path);
          nextThumbPath = path.join(newThumbsDir, tBase);
          await fsp.copyFile(file.thumbnail_path, nextThumbPath);
          copiedTargets.push(nextThumbPath);
          oldFilesToRemove.push(file.thumbnail_path);
        }

        dbUpdates.push({ id: file.id, encryptedPath: nextEncPath, thumbnailPath: nextThumbPath });
      }

      // Atomically update all file paths in SQLite
      this.db.runTransaction(() => {
        for (const u of dbUpdates) {
          this.db.updateFileStoragePaths(u.id, u.encryptedPath, u.thumbnailPath);
        }
      });

      // Persist bootstrap config so future app launches use the new vault directory
      if (this.configPath) {
        await fsp.mkdir(path.dirname(this.configPath), { recursive: true });
        await fsp.writeFile(this.configPath, JSON.stringify({ vaultDir: resolvedNew }, null, 2));
      }

      this.vaultDir = resolvedNew;
      this.encryptedDir = newEncryptedDir;
      this.thumbsDir = newThumbsDir;
      if (thumbnailService) {
        thumbnailService.thumbsDir = newThumbsDir;
      }

      const hideFolder = this.db.getSetting('hide_vault_folder', 'false') === 'true';
      await this.setVaultFolderHidden(hideFolder).catch(() => {});

      // Safely remove old copies only after verified copy & SQLite commit
      for (const oldPath of oldFilesToRemove) {
        await fsp.rm(oldPath, { force: true }).catch(() => {});
      }

      this.db.logActivity(
        'Vault Location Changed',
        resolvedNew,
        `Migrated ${dbUpdates.length} encrypted file(s) safely`,
        'success'
      );

      return { ok: true, migratedCount: dbUpdates.length, vaultDir: resolvedNew };
    } catch (err) {
      // Roll back copied files in new directory; original vault remains untouched
      for (const p of copiedTargets) {
        await fsp.rm(p, { force: true }).catch(() => {});
      }
      throw err;
    }
  }

  /**
   * Audit the Vault Storage Location: verify every encrypted image, video, and document blob
   * passes AES-256-GCM integrity and confirm zero unencrypted media files exist inside vault-storage.
   */
  async auditVaultStorage({ verifyTags = true } = {}) {
    const vaultKey = this.getVaultKey();
    const activeFiles = this.db.listFiles({
      statuses: ['ENCRYPTED', 'HIDDEN', 'SOURCE_REMOVAL_PENDING', 'RESTORE_PENDING', 'RESTORING'],
    });
    const trashedFiles = this.db.listFiles({ includeTrashed: true });
    const allTracked = [...activeFiles, ...trashedFiles];

    let verifiedCount = 0;
    let missingCount = 0;
    let corruptedCount = 0;
    const issues = [];

    for (const f of allTracked) {
      if (!f.encrypted_path || !fs.existsSync(f.encrypted_path)) {
        missingCount++;
        issues.push(`${f.original_name}: encrypted blob missing`);
        continue;
      }
      if (verifyTags) {
        try {
          await encryption.verifyEncryptedFileIntegrity(f.encrypted_path, vaultKey, f.id, {
            baseIV: f.encryption_iv,
            fileSize: f.file_size,
            authTag: f.authentication_tag,
          });
          verifiedCount++;
        } catch (err) {
          corruptedCount++;
          issues.push(`${f.original_name}: ${err.message}`);
        }
      } else {
        verifiedCount++;
      }
    }

    // Check for any accidental unencrypted files inside vaultDir
    const unencryptedFiles = [];
    const scanPlain = async (dir) => {
      if (!fs.existsSync(dir)) return;
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          await scanPlain(full);
        } else if (e.isFile() && !e.name.endsWith('.pvlt') && !e.name.endsWith('.pvthumb')) {
          unencryptedFiles.push(e.name);
        }
      }
    };
    await scanPlain(this.vaultDir);

    const byType = {
      image: allTracked.filter((f) => f.file_type === 'image').length,
      video: allTracked.filter((f) => f.file_type === 'video').length,
      document: allTracked.filter((f) => f.file_type === 'document').length,
    };

    return {
      ok: missingCount === 0 && corruptedCount === 0 && unencryptedFiles.length === 0,
      vaultDir: this.vaultDir,
      totalTracked: allTracked.length,
      byType,
      verifiedCount,
      missingCount,
      corruptedCount,
      unencryptedFiles,
      issues,
    };
  }
}

module.exports = VaultService;
