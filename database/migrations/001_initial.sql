-- PrivateVault Initial Database Schema (SQLite)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  password_salt TEXT NOT NULL,
  password_verifier TEXT NOT NULL,
  wrapped_vault_key TEXT NOT NULL,
  recovery_salt TEXT,
  recovery_verifier TEXT,
  recovery_wrapped_key TEXT,
  display_name TEXT NOT NULL DEFAULT 'Vault Owner',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  folder_name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#8B5CF6',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vault_files (
  id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  original_extension TEXT NOT NULL,
  original_path TEXT NOT NULL,
  encrypted_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  encrypted_size INTEGER NOT NULL DEFAULT 0,
  file_type TEXT NOT NULL CHECK (file_type IN ('image', 'video', 'document')),
  sha256_checksum TEXT NOT NULL,
  encryption_algorithm TEXT NOT NULL DEFAULT 'aes-256-gcm',
  encryption_iv TEXT NOT NULL,
  authentication_tag TEXT NOT NULL,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  duration REAL DEFAULT 0,
  width INTEGER DEFAULT 0,
  height INTEGER DEFAULT 0,
  thumbnail_path TEXT,
  status TEXT NOT NULL DEFAULT 'IMPORT_PENDING' CHECK (
    status IN (
      'IMPORT_PENDING',
      'ENCRYPTING',
      'ENCRYPTED',
      'HIDDEN',
      'RESTORE_PENDING',
      'RESTORING',
      'RESTORED',
      'TRASHED',
      'FAILED',
      'SOURCE_REMOVAL_PENDING'
    )
  ),
  source_removed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  hidden_at TEXT,
  restored_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_vault_files_type ON vault_files(file_type);
CREATE INDEX IF NOT EXISTS idx_vault_files_status ON vault_files(status);
CREATE INDEX IF NOT EXISTS idx_vault_files_folder ON vault_files(folder_id);
CREATE INDEX IF NOT EXISTS idx_vault_files_favorite ON vault_files(is_favorite);
CREATE INDEX IF NOT EXISTS idx_vault_files_created ON vault_files(created_at DESC);

CREATE VIEW IF NOT EXISTS files AS
SELECT
  id,
  original_name,
  encrypted_path,
  mime_type,
  file_size,
  file_type,
  folder_id,
  is_favorite,
  created_at
FROM vault_files;

CREATE TABLE IF NOT EXISTS trash (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id TEXT NOT NULL UNIQUE REFERENCES vault_files(id) ON DELETE CASCADE,
  previous_status TEXT NOT NULL DEFAULT 'ENCRYPTED',
  deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  setting_key TEXT NOT NULL UNIQUE,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transaction_journal (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('HIDE', 'RESTORE', 'SOURCE_REMOVE')),
  state TEXT NOT NULL,
  source_path TEXT,
  temp_path TEXT,
  target_path TEXT,
  expected_size INTEGER DEFAULT 0,
  expected_sha256 TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tx_journal_state ON transaction_journal(state);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  file_name TEXT,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'success',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
