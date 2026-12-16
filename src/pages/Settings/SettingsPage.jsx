import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Shield,
  KeyRound,
  Clock,
  FolderOpen,
  HardDrive,
  Archive,
  Upload,
  Info,
  CheckCircle2,
  User,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { vaultApi } from '../../services/vaultApi';
import { evaluatePasswordStrength, formatBytes } from '../../utils/format';

export default function SettingsPage() {
  const { settings, dashboardData, refreshVaultData, loadAuthStatus, notify } = useVault();

  const [displayName, setDisplayName] = useState(settings.user_name || 'Vault Owner');
  const [autoLockMins, setAutoLockMins] = useState(settings.auto_lock_minutes || '5');
  const [quotaGb, setQuotaGb] = useState(
    String(Math.max(1, Math.round(Number(settings.vault_storage_quota_bytes || 25 * 1024 * 1024 * 1024) / (1024 * 1024 * 1024))))
  );

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Backup & Restore state
  const [backupPassword, setBackupPassword] = useState('');
  const [restoreBackupPassword, setRestoreBackupPassword] = useState('');
  const [busyBackup, setBusyBackup] = useState(false);
  const [migratingVault, setMigratingVault] = useState(false);
  const [auditingVault, setAuditingVault] = useState(false);
  const [auditResult, setAuditResult] = useState(null);
  const [hideVaultFolder, setHideVaultFolder] = useState(settings.hide_vault_folder === 'true');

  useEffect(() => {
    setDisplayName(settings.user_name || 'Vault Owner');
    setAutoLockMins(settings.auto_lock_minutes || '5');
    setQuotaGb(
      String(Math.max(1, Math.round(Number(settings.vault_storage_quota_bytes || 25 * 1024 * 1024 * 1024) / (1024 * 1024 * 1024))))
    );
    setHideVaultFolder(settings.hide_vault_folder === 'true');
  }, [settings]);

  const strength = evaluatePasswordStrength(newPassword);

  const handleSaveGeneral = async () => {
    try {
      await vaultApi.updateSettings({
        user_name: displayName.trim() || 'Vault Owner',
        auto_lock_minutes: autoLockMins,
        vault_storage_quota_bytes: String(Math.max(1, Number(quotaGb) || 25) * 1024 * 1024 * 1024),
      });
      await refreshVaultData();
      await loadAuthStatus();
      notify('success', 'Settings Saved', 'Vault security and storage preferences updated.');
    } catch (err) {
      notify('error', 'Save Failed', err.message);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      notify('warning', 'Weak Password', 'New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      notify('warning', 'Mismatch', 'New passwords do not match.');
      return;
    }
    setChangingPwd(true);
    try {
      const res = await vaultApi.changePassword(currentPassword, newPassword);
      if (!res.ok) {
        notify('error', 'Password Change Failed', res.error);
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        notify('success', 'Master Password Updated', 'Vault key safely re-wrapped with a new salt.');
      }
    } catch (err) {
      notify('error', 'Error', err.message);
    } finally {
      setChangingPwd(false);
    }
  };

  const handleSelectDefaultImport = async () => {
    const dir = await vaultApi.selectDefaultImportDir();
    if (dir) {
      await refreshVaultData();
      notify('success', 'Default Location Updated', dir);
    }
  };

  const handleCreateBackup = async () => {
    if (backupPassword.length < 6) {
      notify('warning', 'Backup Password Required', 'Enter at least 6 characters to encrypt your backup archive.');
      return;
    }
    setBusyBackup(true);
    try {
      const res = await vaultApi.createBackup(backupPassword);
      if (!res.canceled) {
        setBackupPassword('');
        notify('success', 'Encrypted Backup Saved', `${res.fileCount} files backed up (${formatBytes(res.size)}).`);
      }
    } catch (err) {
      notify('error', 'Backup Failed', err.message);
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreBackupPassword) {
      notify('warning', 'Password Required', 'Enter the backup archive password.');
      return;
    }
    setBusyBackup(true);
    try {
      const res = await vaultApi.restoreBackup(restoreBackupPassword);
      if (!res.canceled) {
        setRestoreBackupPassword('');
        await refreshVaultData();
        notify('success', 'Backup Restored', `Restored ${res.restoredCount} encrypted file(s) into vault.`);
      }
    } catch (err) {
      notify('error', 'Restore Failed', err.message);
    } finally {
      setBusyBackup(false);
    }
  };

  const handleChangeVaultLocation = async () => {
    setMigratingVault(true);
    try {
      const res = await vaultApi.changeVaultLocation();
      if (!res?.canceled) {
        await refreshVaultData();
        notify(
          'success',
          'Vault Storage Moved',
          `Safely migrated ${res.migratedCount} encrypted file(s) to ${res.vaultDir}`
        );
      }
    } catch (err) {
      notify('error', 'Migration Failed', err.message);
    } finally {
      setMigratingVault(false);
    }
  };

  const handleToggleHideVaultFolder = async () => {
    const next = !hideVaultFolder;
    try {
      await vaultApi.toggleHideVaultFolder(next);
      setHideVaultFolder(next);
      await refreshVaultData();
      notify(
        'success',
        next ? 'Vault Folder Hidden in Explorer' : 'Vault Folder Visible in Explorer',
        'All files remain AES-256-GCM encrypted in vault-storage.'
      );
    } catch (err) {
      notify('error', 'Folder Attribute Error', err.message);
    }
  };

  const handleAuditVault = async () => {
    setAuditingVault(true);
    try {
      const res = await vaultApi.auditVaultStorage();
      setAuditResult(res);
      if (res.ok) {
        notify(
          'success',
          'Vault Integrity Verified',
          `${res.verifiedCount} encrypted file(s) verified (0 unencrypted files in vault).`
        );
      } else {
        notify('warning', 'Vault Audit Alert', `${res.issues.length} issue(s) detected.`);
      }
    } catch (err) {
      notify('error', 'Audit Failed', err.message);
    } finally {
      setAuditingVault(false);
    }
  };

  const stats = dashboardData?.stats || {};

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5 max-w-5xl mx-auto pb-8"
    >
      <div>
        <h1 className="font-display text-2xl font-extrabold text-white">Security Center & Settings</h1>
        <p className="text-xs text-slate-400 mt-1">Manage encryption credentials, auto-lock, vault storage, and encrypted backups.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* General & Auto-Lock */}
        <div className="obsidian-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <User className="w-4 h-4 text-violet-400" />
            <h2 className="font-display font-bold text-sm text-white">Profile & Auto-Lock</h2>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Vault Owner Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl obsidian-input text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" /> Auto-Lock Duration
              </label>
              <select
                value={autoLockMins}
                onChange={(e) => setAutoLockMins(e.target.value)}
                className="w-full px-3 py-2 rounded-xl obsidian-input text-xs"
              >
                <option value="1">1 Minute</option>
                <option value="5">5 Minutes</option>
                <option value="15">15 Minutes</option>
                <option value="30">30 Minutes</option>
                <option value="0">Never</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Vault Storage Quota (GB)</label>
              <input
                type="number"
                min={1}
                max={2000}
                value={quotaGb}
                onChange={(e) => setQuotaGb(e.target.value)}
                className="w-full px-3 py-2 rounded-xl obsidian-input text-xs"
              />
              <div className="flex items-center gap-1.5 mt-1.5">
                {['25', '50', '100', '250'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuotaGb(preset)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition ${
                      quotaGb === preset
                        ? 'bg-violet-500/30 text-violet-200 border border-violet-400/50'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {preset} GB
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Default Import Location</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={settings.default_import_location || 'System Pictures Folder'}
                className="flex-1 px-3 py-2 rounded-xl obsidian-input text-xs text-slate-400 truncate"
              />
              <button
                type="button"
                onClick={handleSelectDefaultImport}
                className="px-3 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-cyan-300 flex items-center gap-1"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Browse
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveGeneral}
            className="w-full py-2.5 rounded-xl btn-vault-primary text-xs font-semibold text-white"
          >
            Save Preferences
          </button>
        </div>

        {/* Change Master Password */}
        <form onSubmit={handleChangePassword} className="obsidian-card rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display font-bold text-sm text-white">Change Master Password</h2>
          </div>
          <p className="text-[11px] text-slate-400">
            Safely re-wraps your 256-bit vault encryption key using a new scrypt salt without re-encrypting stored media.
          </p>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl obsidian-input text-xs"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">New Master Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl obsidian-input text-xs"
            />
            {newPassword && (
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Strength:</span>
                <span className={`font-semibold ${strength.text}`}>{strength.label}</span>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Confirm New Password</label>
            <input
              type="password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl obsidian-input text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={changingPwd}
            className="w-full py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/35 text-xs font-semibold text-cyan-200 transition"
          >
            {changingPwd ? 'Re-wrapping Vault Key...' : 'Update Master Password'}
          </button>
        </form>

        {/* Encrypted Backup & Restore */}
        <div className="obsidian-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Archive className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display font-bold text-sm text-white">Encrypted Backup & Restore</h2>
          </div>
          <p className="text-[11px] text-slate-400">
            Export an AES-256-GCM encrypted `.pvbackup` archive containing your vault blobs, thumbnails, and metadata.
          </p>

          <div className="space-y-2.5 p-3.5 rounded-xl bg-[#0D101B] border border-white/6">
            <label className="block text-xs font-semibold text-slate-200">Create Encrypted Backup</label>
            <div className="flex gap-2">
              <input
                type="password"
                value={backupPassword}
                onChange={(e) => setBackupPassword(e.target.value)}
                placeholder="Backup archive password (min 6 chars)"
                className="flex-1 px-3 py-2 rounded-xl obsidian-input text-xs"
              />
              <button
                type="button"
                disabled={busyBackup}
                onClick={handleCreateBackup}
                className="px-4 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white shrink-0"
              >
                Export Backup
              </button>
            </div>
          </div>

          <div className="space-y-2.5 p-3.5 rounded-xl bg-[#0D101B] border border-white/6">
            <label className="block text-xs font-semibold text-slate-200">Restore From Backup</label>
            <div className="flex gap-2">
              <input
                type="password"
                value={restoreBackupPassword}
                onChange={(e) => setRestoreBackupPassword(e.target.value)}
                placeholder="Enter backup archive password"
                className="flex-1 px-3 py-2 rounded-xl obsidian-input text-xs"
              />
              <button
                type="button"
                disabled={busyBackup}
                onClick={handleRestoreBackup}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-100 flex items-center gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5" /> Restore
              </button>
            </div>
          </div>
        </div>

        {/* Storage & About */}
        <div className="obsidian-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-4 h-4 text-violet-400" />
            <h2 className="font-display font-bold text-sm text-white">Storage & System Info</h2>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[#0D101B] border border-white/6 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-slate-500">Vault Storage Location</p>
                <button
                  type="button"
                  disabled={migratingVault}
                  onClick={handleChangeVaultLocation}
                  className="px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/35 text-[11px] font-semibold text-violet-200 transition disabled:opacity-50"
                >
                  {migratingVault ? 'Migrating...' : 'Change Location'}
                </button>
              </div>
              <p className="text-slate-200 font-mono text-[11px] break-all">
                {settings.vault_storage_location || 'Local UserData Vault'}
              </p>
              <p className="text-[10px] text-slate-400">
                Stores encrypted <code className="text-cyan-300">.pvlt</code> blobs & thumbnails for all hidden images, videos, and documents.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#0D101B] border border-white/6 flex items-center justify-between gap-3">
              <div>
                <p className="text-slate-200 font-semibold">Hide Vault Folder in Windows Explorer</p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Adds Windows hidden attribute on top of primary AES-256-GCM encryption
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleHideVaultFolder}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition shrink-0 ${
                  hideVaultFolder
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-white/6 border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {hideVaultFolder ? 'Hidden' : 'Visible'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#0D101B] border border-white/6">
                <p className="text-slate-500">Encrypted Footprint</p>
                <p className="text-white font-bold mt-0.5">{formatBytes(stats.totalEncryptedBytes || 0)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[#0D101B] border border-white/6">
                <p className="text-slate-500">Free Disk Space</p>
                <p className="text-emerald-300 font-bold mt-0.5">
                  {formatBytes(dashboardData?.availableDiskBytes || 0)}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={auditingVault}
                onClick={handleAuditVault}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 transition disabled:opacity-50"
              >
                <Shield className="w-3.5 h-3.5" />
                {auditingVault ? 'Verifying GCM Tags...' : 'Verify Encrypted Vault Storage'}
              </button>
              {auditResult && (
                <span className={`text-[11px] font-medium ${auditResult.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {auditResult.verifiedCount} verified ({auditResult.byType.image} img, {auditResult.byType.video} vid,{' '}
                  {auditResult.byType.document} doc) • {auditResult.unencryptedFiles.length} plaintext
                </span>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-white/8 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Info className="w-4 h-4 text-cyan-400" />
              <span>PrivateVault v{settings.app_version || '1.0.0'} Pro</span>
            </div>
            <span className="inline-flex items-center gap-1 text-emerald-300 text-[11px]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Electron {settings.electron_version || '35'} • AES-256-GCM
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
