const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

class DatabaseService {
  constructor(dbPath, migrationsDir) {
    this.dbPath = dbPath;
    this.migrationsDir = migrationsDir;
    this.db = null;
    this._txDepth = 0;
  }

  init() {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    this.runMigrations();
    this.seedDefaults();
    return this;
  }

  runTransaction(fn) {
    const isOuter = this._txDepth === 0;
    if (isOuter) this.db.exec('BEGIN IMMEDIATE');
    this._txDepth++;
    try {
      const result = fn();
      this._txDepth--;
      if (isOuter) this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this._txDepth = Math.max(0, this._txDepth - 1);
      if (isOuter) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
      }
      throw err;
    }
  }

  runMigrations() {
    const files = fs
      .readdirSync(this.migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const sql = fs.readFileSync(path.join(this.migrationsDir, file), 'utf8');
      this.db.exec(sql);
    }
  }

  seedDefaults() {
    const defaultQuota25Gb = String(25 * 1024 * 1024 * 1024);
    const oldDefaultQuota5Gb = String(5 * 1024 * 1024 * 1024);
    const defaults = [
      ['auto_lock_minutes', '5'],
      ['theme', 'obsidian'],
      ['default_import_location', ''],
      ['vault_storage_quota_bytes', defaultQuota25Gb],
      ['privacy_mode', 'false'],
      ['user_initials', 'PV'],
      ['user_name', 'Vault Owner'],
    ];

    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO settings (setting_key, setting_value) VALUES (?, ?)`
    );
    this.runTransaction(() => {
      for (const [k, v] of defaults) {
        insert.run(k, v);
      }
      // Upgrade legacy 5 GB default quota to 25 GB for existing vaults
      this.db
        .prepare(
          `UPDATE settings
           SET setting_value = ?, updated_at = datetime('now')
           WHERE setting_key = 'vault_storage_quota_bytes' AND setting_value = ?`
        )
        .run(defaultQuota25Gb, oldDefaultQuota5Gb);
    });
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  // --- Users / Auth ---
  hasUser() {
    const row = this.db.prepare(`SELECT COUNT(*) AS count FROM users`).get();
    return Number(row.count) > 0;
  }

  getUser() {
    return this.db.prepare(`SELECT * FROM users ORDER BY id ASC LIMIT 1`).get() || null;
  }

  createUser(record) {
    return this.db
      .prepare(
        `INSERT INTO users (
          password_salt, password_verifier, wrapped_vault_key,
          recovery_salt, recovery_verifier, recovery_wrapped_key, display_name
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.password_salt,
        record.password_verifier,
        record.wrapped_vault_key,
        record.recovery_salt ?? null,
        record.recovery_verifier ?? null,
        record.recovery_wrapped_key ?? null,
        record.display_name || 'Vault Owner'
      );
  }

  updateUserCredentials(userId, creds) {
    return this.db
      .prepare(
        `UPDATE users
         SET password_salt = ?,
             password_verifier = ?,
             wrapped_vault_key = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(creds.password_salt, creds.password_verifier, creds.wrapped_vault_key, userId);
  }

  updateUserDisplayName(userId, displayName) {
    return this.db
      .prepare(`UPDATE users SET display_name = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(displayName, userId);
  }

  // --- Vault Files ---
  insertVaultFile(file) {
    return this.db
      .prepare(
        `INSERT INTO vault_files (
          id, original_name, original_extension, original_path, encrypted_path,
          mime_type, file_size, encrypted_size, file_type, sha256_checksum,
          encryption_algorithm, encryption_iv, authentication_tag, folder_id,
          is_favorite, duration, width, height, thumbnail_path, status,
          source_removed, hidden_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        file.id,
        file.original_name,
        file.original_extension,
        file.original_path,
        file.encrypted_path,
        file.mime_type,
        file.file_size,
        file.encrypted_size,
        file.file_type,
        file.sha256_checksum,
        file.encryption_algorithm || 'aes-256-gcm',
        file.encryption_iv,
        file.authentication_tag,
        file.folder_id ?? null,
        file.is_favorite ? 1 : 0,
        file.duration ?? 0,
        file.width ?? 0,
        file.height ?? 0,
        file.thumbnail_path ?? null,
        file.status,
        file.source_removed ? 1 : 0,
        file.hidden_at ?? null
      );
  }

  updateFileStatus(id, status, extra = {}) {
    const sets = ['status = ?', "updated_at = datetime('now')"];
    const args = [status];

    if (extra.hidden_at !== undefined) {
      sets.push('hidden_at = ?');
      args.push(extra.hidden_at);
    }
    if (extra.restored_at !== undefined) {
      sets.push('restored_at = ?');
      args.push(extra.restored_at);
    }
    if (extra.source_removed !== undefined) {
      sets.push('source_removed = ?');
      args.push(extra.source_removed ? 1 : 0);
    }
    if (extra.thumbnail_path !== undefined) {
      sets.push('thumbnail_path = ?');
      args.push(extra.thumbnail_path);
    }
    if (extra.duration !== undefined) {
      sets.push('duration = ?');
      args.push(extra.duration);
    }
    if (extra.width !== undefined) {
      sets.push('width = ?');
      args.push(extra.width);
    }
    if (extra.height !== undefined) {
      sets.push('height = ?');
      args.push(extra.height);
    }

    args.push(id);
    return this.db.prepare(`UPDATE vault_files SET ${sets.join(', ')} WHERE id = ?`).run(...args);
  }

  updateFileStoragePaths(id, encryptedPath, thumbnailPath) {
    return this.db
      .prepare(
        `UPDATE vault_files
         SET encrypted_path = ?, thumbnail_path = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(encryptedPath, thumbnailPath ?? null, id);
  }

  getFileById(id) {
    return (
      this.db
        .prepare(
          `SELECT vf.*, f.folder_name
           FROM vault_files vf
           LEFT JOIN folders f ON vf.folder_id = f.id
           WHERE vf.id = ?`
        )
        .get(id) || null
    );
  }

  listFiles(filters = {}) {
    const where = [];
    const args = [];

    if (filters.includeTrashed) {
      where.push(`vf.status = 'TRASHED'`);
    } else if (filters.statuses && Array.isArray(filters.statuses) && filters.statuses.length) {
      const placeholders = filters.statuses.map(() => '?').join(', ');
      where.push(`vf.status IN (${placeholders})`);
      args.push(...filters.statuses);
    } else if (filters.includeRestored) {
      where.push(`vf.status != 'TRASHED'`);
    } else {
      where.push(`vf.status IN ('ENCRYPTED', 'HIDDEN', 'SOURCE_REMOVAL_PENDING', 'RESTORE_PENDING', 'RESTORING')`);
    }

    if (filters.fileType && filters.fileType !== 'all') {
      where.push(`vf.file_type = ?`);
      args.push(filters.fileType);
    }
    if (filters.folderId) {
      where.push(`vf.folder_id = ?`);
      args.push(filters.folderId);
    }
    if (filters.favoritesOnly) {
      where.push(`vf.is_favorite = 1`);
    }
    if (filters.search && filters.search.trim()) {
      where.push(`(LOWER(vf.original_name) LIKE ? OR LOWER(COALESCE(f.folder_name, '')) LIKE ?)`);
      const q = `%${filters.search.trim().toLowerCase()}%`;
      args.push(q, q);
    }

    let orderBy = 'vf.created_at DESC';
    if (filters.sortBy === 'name_asc') orderBy = 'vf.original_name COLLATE NOCASE ASC';
    else if (filters.sortBy === 'name_desc') orderBy = 'vf.original_name COLLATE NOCASE DESC';
    else if (filters.sortBy === 'size_desc') orderBy = 'vf.file_size DESC';
    else if (filters.sortBy === 'size_asc') orderBy = 'vf.file_size ASC';
    else if (filters.sortBy === 'oldest') orderBy = 'vf.created_at ASC';

    const limitClause = filters.limit ? `LIMIT ${Math.max(1, Math.min(1000, Number(filters.limit)))}` : '';

    return this.db
      .prepare(
        `SELECT vf.*, f.folder_name, t.deleted_at
         FROM vault_files vf
         LEFT JOIN folders f ON vf.folder_id = f.id
         LEFT JOIN trash t ON vf.id = t.file_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}
         ${limitClause}`
      )
      .all(...args);
  }

  renameFile(id, newName) {
    return this.db
      .prepare(`UPDATE vault_files SET original_name = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(newName, id);
  }

  toggleFavorite(id) {
    return this.db
      .prepare(
        `UPDATE vault_files
         SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END,
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(id);
  }

  moveFileToFolder(id, folderId) {
    return this.db
      .prepare(`UPDATE vault_files SET folder_id = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(folderId || null, id);
  }

  moveToTrash(id) {
    const file = this.getFileById(id);
    if (!file) throw new Error('File not found.');
    this.runTransaction(() => {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO trash (file_id, previous_status, deleted_at) VALUES (?, ?, datetime('now'))`
        )
        .run(id, file.status === 'TRASHED' ? 'HIDDEN' : file.status);
      this.db
        .prepare(`UPDATE vault_files SET status = 'TRASHED', updated_at = datetime('now') WHERE id = ?`)
        .run(id);
    });
  }

  restoreFromTrash(id) {
    const trashRow = this.db.prepare(`SELECT * FROM trash WHERE file_id = ?`).get(id);
    const prevStatus = trashRow?.previous_status || 'HIDDEN';
    this.runTransaction(() => {
      this.db.prepare(`DELETE FROM trash WHERE file_id = ?`).run(id);
      this.db
        .prepare(`UPDATE vault_files SET status = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(prevStatus, id);
    });
  }

  deleteFileRecordPermanently(id) {
    this.runTransaction(() => {
      this.db.prepare(`DELETE FROM trash WHERE file_id = ?`).run(id);
      this.db.prepare(`DELETE FROM vault_files WHERE id = ?`).run(id);
    });
  }

  getDashboardStats() {
    const activeStatuses = "('ENCRYPTED', 'HIDDEN', 'SOURCE_REMOVAL_PENDING', 'RESTORE_PENDING', 'RESTORING')";
    const summary = this.db
      .prepare(
        `SELECT
          COUNT(*) AS totalFiles,
          COALESCE(SUM(CASE WHEN file_type = 'image' THEN 1 ELSE 0 END), 0) AS totalImages,
          COALESCE(SUM(CASE WHEN file_type = 'video' THEN 1 ELSE 0 END), 0) AS totalVideos,
          COALESCE(SUM(CASE WHEN file_type = 'document' THEN 1 ELSE 0 END), 0) AS totalDocuments,
          COALESCE(SUM(file_size), 0) AS totalPlainBytes,
          COALESCE(SUM(encrypted_size), 0) AS totalEncryptedBytes,
          COALESCE(SUM(CASE WHEN file_type = 'image' THEN file_size ELSE 0 END), 0) AS imageBytes,
          COALESCE(SUM(CASE WHEN file_type = 'video' THEN file_size ELSE 0 END), 0) AS videoBytes,
          COALESCE(SUM(CASE WHEN file_type = 'document' THEN file_size ELSE 0 END), 0) AS documentBytes,
          COALESCE(SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END), 0) AS totalFavorites
         FROM vault_files
         WHERE status IN ${activeStatuses}`
      )
      .get();

    const trashCount = this.db.prepare(`SELECT COUNT(*) AS count FROM vault_files WHERE status = 'TRASHED'`).get().count;
    const folderCount = this.db.prepare(`SELECT COUNT(*) AS count FROM folders`).get().count;
    const pendingSourceRemoval = this.db
      .prepare(`SELECT COUNT(*) AS count FROM vault_files WHERE status = 'SOURCE_REMOVAL_PENDING'`)
      .get().count;

    return {
      totalFiles: Number(summary.totalFiles || 0),
      totalImages: Number(summary.totalImages || 0),
      totalVideos: Number(summary.totalVideos || 0),
      totalDocuments: Number(summary.totalDocuments || 0),
      totalPlainBytes: Number(summary.totalPlainBytes || 0),
      totalEncryptedBytes: Number(summary.totalEncryptedBytes || 0),
      imageBytes: Number(summary.imageBytes || 0),
      videoBytes: Number(summary.videoBytes || 0),
      documentBytes: Number(summary.documentBytes || 0),
      totalFavorites: Number(summary.totalFavorites || 0),
      trashCount: Number(trashCount || 0),
      folderCount: Number(folderCount || 0),
      pendingSourceRemoval: Number(pendingSourceRemoval || 0),
    };
  }

  // --- Folders / Collections ---
  listFolders() {
    return this.db
      .prepare(
        `SELECT f.*,
          COUNT(vf.id) AS file_count,
          COALESCE(SUM(vf.file_size), 0) AS total_size
         FROM folders f
         LEFT JOIN vault_files vf
           ON vf.folder_id = f.id
           AND vf.status IN ('ENCRYPTED', 'HIDDEN', 'SOURCE_REMOVAL_PENDING')
         GROUP BY f.id
         ORDER BY f.created_at DESC`
      )
      .all();
  }

  createFolder(id, folderName, color = '#8B5CF6') {
    return this.db
      .prepare(`INSERT INTO folders (id, folder_name, color) VALUES (?, ?, ?)`)
      .run(id, folderName.trim(), color);
  }

  renameFolder(id, folderName) {
    return this.db
      .prepare(`UPDATE folders SET folder_name = ? WHERE id = ?`)
      .run(folderName.trim(), id);
  }

  deleteFolder(id) {
    this.runTransaction(() => {
      this.db.prepare(`UPDATE vault_files SET folder_id = NULL WHERE folder_id = ?`).run(id);
      this.db.prepare(`DELETE FROM folders WHERE id = ?`).run(id);
    });
  }

  // --- Settings ---
  getAllSettings() {
    const rows = this.db.prepare(`SELECT setting_key, setting_value FROM settings`).all();
    const map = {};
    for (const r of rows) map[r.setting_key] = r.setting_value;
    return map;
  }

  getSetting(key, fallback = null) {
    const row = this.db.prepare(`SELECT setting_value FROM settings WHERE setting_key = ?`).get(key);
    return row ? row.setting_value : fallback;
  }

  setSetting(key, value) {
    return this.db
      .prepare(
        `INSERT INTO settings (setting_key, setting_value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(setting_key) DO UPDATE SET
           setting_value = excluded.setting_value,
           updated_at = datetime('now')`
      )
      .run(key, String(value));
  }

  // --- Transaction Journal (Crash Recovery) ---
  createJournalEntry(entry) {
    return this.db
      .prepare(
        `INSERT INTO transaction_journal (
          id, file_id, operation, state, source_path, temp_path, target_path, expected_size, expected_sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.file_id,
        entry.operation,
        entry.state,
        entry.source_path ?? null,
        entry.temp_path ?? null,
        entry.target_path ?? null,
        entry.expected_size ?? 0,
        entry.expected_sha256 ?? null
      );
  }

  updateJournalState(id, state, errorMessage = null) {
    return this.db
      .prepare(
        `UPDATE transaction_journal
         SET state = ?, error_message = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(state, errorMessage, id);
  }

  getIncompleteJournalEntries() {
    return this.db
      .prepare(
        `SELECT * FROM transaction_journal
         WHERE state NOT IN ('COMPLETED', 'ROLLED_BACK', 'FAILED')
         ORDER BY created_at ASC`
      )
      .all();
  }

  // --- Activity Log ---
  logActivity(action, fileName = null, details = null, status = 'success') {
    return this.db
      .prepare(`INSERT INTO activity_log (action, file_name, details, status) VALUES (?, ?, ?, ?)`)
      .run(action, fileName, details, status);
  }

  getRecentActivity(limit = 20) {
    return this.db.prepare(`SELECT * FROM activity_log ORDER BY id DESC LIMIT ?`).all(limit);
  }
}

module.exports = DatabaseService;
