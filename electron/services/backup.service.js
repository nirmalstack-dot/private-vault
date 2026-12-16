const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('jszip');
const encryption = require('./encryption.service');

class BackupService {
  constructor({ dbService, vaultService }) {
    this.db = dbService;
    this.vault = vaultService;
  }

  /**
   * Create a password-protected encrypted .pvbackup archive containing:
   * - Encrypted vault key credentials & metadata manifest
   * - All encrypted .pvlt files & .pvthumb thumbnails
   * - Folders, settings, and vault_files SQLite metadata
   */
  async createEncryptedBackup(destPath, backupPassword) {
    const vaultKey = this.vault.getVaultKey();
    if (!backupPassword || backupPassword.length < 6) {
      throw new Error('Backup password must be at least 6 characters.');
    }

    const files = this.db.listFiles({ includeRestored: true });
    const trashed = this.db.listFiles({ includeTrashed: true });
    const allFiles = [...files, ...trashed];
    const folders = this.db.listFolders();
    const settings = this.db.getAllSettings();
    const user = this.db.getUser();

    const manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      user: {
        password_salt: user.password_salt,
        password_verifier: user.password_verifier,
        wrapped_vault_key: user.wrapped_vault_key,
        recovery_salt: user.recovery_salt,
        recovery_verifier: user.recovery_verifier,
        recovery_wrapped_key: user.recovery_wrapped_key,
        display_name: user.display_name,
      },
      folders,
      settings,
      files: allFiles,
    };

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));

    const encFolder = zip.folder('encrypted');
    const thumbFolder = zip.folder('thumbnails');

    for (const file of allFiles) {
      if (file.encrypted_path && fs.existsSync(file.encrypted_path)) {
        const data = await fsp.readFile(file.encrypted_path);
        encFolder.file(path.basename(file.encrypted_path), data);
      }
      if (file.thumbnail_path && fs.existsSync(file.thumbnail_path)) {
        const tData = await fsp.readFile(file.thumbnail_path);
        thumbFolder.file(path.basename(file.thumbnail_path), tData);
      }
    }

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    // Encrypt the entire backup archive using a scrypt key derived from backupPassword
    const salt = crypto.randomBytes(32);
    const derived = await encryption.deriveKeyScrypt(backupPassword, salt);
    try {
      const encryptedPayload = encryption.encryptBuffer(zipBuf, derived, 'privatevault-backup-v1');
      const header = Buffer.concat([Buffer.from('PVBK', 'ascii'), Buffer.from([1]), salt]);
      const finalOutput = Buffer.concat([header, encryptedPayload]);
      await fsp.mkdir(path.dirname(destPath), { recursive: true });
      await fsp.writeFile(destPath, finalOutput);
      this.db.logActivity('Backup Created', path.basename(destPath), `${allFiles.length} encrypted files backed up`, 'success');
      return { ok: true, path: destPath, fileCount: allFiles.length, size: finalOutput.length };
    } finally {
      encryption.zeroize(derived);
    }
  }

  /**
   * Restore vault contents from a .pvbackup archive.
   */
  async restoreFromEncryptedBackup(backupPath, backupPassword) {
    this.vault.getVaultKey(); // Require unlocked current session
    const raw = await fsp.readFile(backupPath);
    if (raw.length < 40 || !raw.subarray(0, 4).equals(Buffer.from('PVBK', 'ascii'))) {
      throw new Error('Invalid PrivateVault backup file.');
    }

    const salt = raw.subarray(5, 37);
    const payload = raw.subarray(37);
    const derived = await encryption.deriveKeyScrypt(backupPassword, salt);

    let zipBuf;
    try {
      zipBuf = encryption.decryptBuffer(payload, derived, 'privatevault-backup-v1');
    } catch {
      throw new Error('Incorrect backup password or corrupted backup file.');
    } finally {
      encryption.zeroize(derived);
    }

    const zip = await JSZip.loadAsync(zipBuf);
    const manifestStr = await zip.file('manifest.json')?.async('string');
    if (!manifestStr) throw new Error('Backup manifest missing.');
    const manifest = JSON.parse(manifestStr);

    // Restore folders
    for (const folder of manifest.folders || []) {
      const existing = this.db.db.prepare(`SELECT id FROM folders WHERE id = ?`).get(folder.id);
      if (!existing) {
        try {
          this.db.createFolder(folder.id, folder.folder_name, folder.color || '#8B5CF6');
        } catch {
          // Folder name collision: append suffix
          this.db.createFolder(folder.id, `${folder.folder_name} (Restored)`, folder.color || '#8B5CF6');
        }
      }
    }

    // Restore encrypted files & metadata
    let restoredCount = 0;
    for (const file of manifest.files || []) {
      if (file.status === 'RESTORED') continue;
      const encBase = file.encrypted_path ? path.basename(file.encrypted_path) : `${file.id}.pvlt`;
      const zipEncEntry = zip.folder('encrypted').file(encBase);
      if (!zipEncEntry) continue;

      const destEncPath = path.join(this.vault.encryptedDir, encBase);
      const encBytes = await zipEncEntry.async('nodebuffer');
      await fsp.writeFile(destEncPath, encBytes);

      let destThumbPath = null;
      if (file.thumbnail_path) {
        const thumbBase = path.basename(file.thumbnail_path);
        const zipThumbEntry = zip.folder('thumbnails').file(thumbBase);
        if (zipThumbEntry) {
          destThumbPath = path.join(this.vault.thumbsDir, thumbBase);
          await fsp.writeFile(destThumbPath, await zipThumbEntry.async('nodebuffer'));
        }
      }

      const existing = this.db.getFileById(file.id);
      if (!existing) {
        this.db.insertVaultFile({
          ...file,
          encrypted_path: destEncPath,
          thumbnail_path: destThumbPath,
          folder_id: file.folder_id || null,
          is_favorite: file.is_favorite ? 1 : 0,
          source_removed: file.source_removed ? 1 : 0,
        });
        restoredCount++;
      }
    }

    this.db.logActivity('Backup Restored', path.basename(backupPath), `Restored ${restoredCount} file(s) from backup`, 'success');
    return { ok: true, restoredCount };
  }
}

module.exports = BackupService;
