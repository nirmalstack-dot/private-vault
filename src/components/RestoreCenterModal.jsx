import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  FolderOpen,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Lock,
  FileImage,
  FileVideo,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { vaultApi } from '../services/vaultApi';
import { formatBytes, formatRelativeTime } from '../utils/format';

export default function RestoreCenterModal() {
  const {
    restoreModalOpen,
    setRestoreModalOpen,
    restorePreselectIds,
    refreshVaultData,
    notify,
  } = useVault();

  const [files, setFiles] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [destinationDir, setDestinationDir] = useState(''); // '' = original location
  const [removeFromVault, setRemoveFromVault] = useState(false);
  const [overwritePolicy, setOverwritePolicy] = useState('ask');
  const [authPassword, setAuthPassword] = useState('');
  const [step, setStep] = useState('select'); // 'select' | 'confirm' | 'restoring' | 'conflicts' | 'done'
  const [conflicts, setConflicts] = useState([]);
  const [results, setResults] = useState({ restored: [], failed: [] });
  const [progressInfo, setProgressInfo] = useState({ percent: 0, completed: 0, index: 0, totalCount: 0 });
  const [authError, setAuthError] = useState('');
  const [filterText, setFilterText] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [listLimit, setListLimit] = useState(80);

  useEffect(() => {
    if (!restoreModalOpen) return;
    vaultApi
      .listFiles({})
      .then((list) => {
        setFiles(list);
        if (restorePreselectIds && restorePreselectIds.length > 0) {
          setSelectedIds(new Set(restorePreselectIds));
        } else {
          setSelectedIds(new Set());
        }
      })
      .catch(() => {});
  }, [restoreModalOpen, restorePreselectIds]);

  useEffect(() => {
    const unsub = vaultApi.onProgress((p) => {
      if (p.operation === 'restore') setProgressInfo(p);
    });
    return () => unsub();
  }, []);

  if (!restoreModalOpen) return null;

  const closeModal = () => {
    if (step === 'restoring') return;
    setStep('select');
    setAuthPassword('');
    setAuthError('');
    setConflicts([]);
    setFilterText('');
    setListLimit(80);
    setRestoreModalOpen(false);
  };

  const toggleId = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pickDestination = async () => {
    const chosen = await vaultApi.pickRestoreDestination();
    if (chosen) setDestinationDir(chosen);
  };

  const executeRestore = async (targetIds, policyOverride = null) => {
    setAuthError('');
    if (step === 'confirm') {
      const valid = await vaultApi.verifyPassword(authPassword);
      if (!valid) {
        setAuthError('Master password verification failed.');
        return;
      }
    }

    setStep('restoring');
    try {
      const res = await vaultApi.restoreFiles({
        fileIds: targetIds,
        destinationDir: destinationDir || null,
        removeFromVault,
        overwritePolicy: policyOverride || overwritePolicy,
      });

      await refreshVaultData();
      setResults({ restored: res.restored || [], failed: res.failed || [] });

      if (res.conflicts && res.conflicts.length > 0) {
        setConflicts(res.conflicts);
        setStep('conflicts');
        return;
      }

      if (res.canceled) {
        notify('info', 'Export Cancelled', `${res.restored.length} file(s) restored before cancellation.`);
      } else if (res.failed && res.failed.length > 0) {
        notify('error', 'Restore Warning', res.failed[0].error);
      } else {
        notify('success', 'Files Restored', `${res.restored.length} file(s) decrypted and verified.`);
      }
      setStep('done');
    } catch (err) {
      notify('error', 'Restore Failed', err.message);
      setStep('select');
    }
  };

  const FileIcon = ({ type }) => {
    if (type === 'image') return <FileImage className="w-4 h-4 text-violet-400" />;
    if (type === 'video') return <FileVideo className="w-4 h-4 text-cyan-400" />;
    return <FileText className="w-4 h-4 text-emerald-400" />;
  };

  const filteredFiles = files.filter((f) => {
    if (filterType !== 'all' && f.file_type !== filterType) return false;
    if (filterText.trim()) {
      return f.original_name.toLowerCase().includes(filterText.trim().toLowerCase());
    }
    return true;
  });

  const selectedArray = [...selectedIds];

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className="w-full max-w-3xl obsidian-card rounded-3xl overflow-hidden flex flex-col max-h-[88vh]"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center">
                <RotateCcw className="w-4 h-4 text-cyan-300" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base text-white">Restore Center — Unhide & Export</h2>
                <p className="text-xs text-slate-400">AES-256-GCM tag & SHA-256 checksum verified restoration</p>
              </div>
            </div>
            {step !== 'restoring' && (
              <button onClick={closeModal} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="p-6 overflow-y-auto flex-1 space-y-5">
            {step === 'select' && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#0D101B] border border-white/8 p-3.5 space-y-2">
                    <label className="text-xs font-semibold text-slate-300 block">Destination Folder</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={destinationDir || 'Original Source Location (Per File)'}
                        className="flex-1 px-3 py-1.5 rounded-xl obsidian-input text-xs text-slate-300 truncate"
                      />
                      <button
                        type="button"
                        onClick={pickDestination}
                        className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-cyan-300 flex items-center gap-1 shrink-0"
                      >
                        <FolderOpen className="w-3.5 h-3.5" /> Choose
                      </button>
                      {destinationDir && (
                        <button
                          type="button"
                          onClick={() => setDestinationDir('')}
                          className="text-[11px] text-slate-400 hover:text-white"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0D101B] border border-white/8 p-3.5 space-y-2">
                    <label className="text-xs font-semibold text-slate-300 block">Vault Retention Mode</label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRemoveFromVault(false)}
                        className={`flex-1 py-1.5 px-2.5 rounded-xl text-xs font-medium border transition ${
                          !removeFromVault
                            ? 'bg-violet-500/20 border-violet-500/45 text-violet-200'
                            : 'bg-white/5 border-transparent text-slate-400'
                        }`}
                      >
                        Restore & Keep
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveFromVault(true)}
                        className={`flex-1 py-1.5 px-2.5 rounded-xl text-xs font-medium border transition ${
                          removeFromVault
                            ? 'bg-cyan-500/20 border-cyan-500/45 text-cyan-200'
                            : 'bg-white/5 border-transparent text-slate-400'
                        }`}
                      >
                        Restore & Remove
                      </button>
                    </div>
                  </div>
                </div>

                {/* Search + Filter */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="Filter vault files by name..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl obsidian-input text-xs"
                  />
                  <div className="flex items-center gap-1">
                    {['all', 'image', 'video', 'document'].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFilterType(t)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize ${
                          filterType === t
                            ? 'bg-violet-500/25 text-violet-200 border border-violet-500/40'
                            : 'bg-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {t === 'all' ? 'All' : `${t}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* File table */}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">
                    {filteredFiles.length} matching file(s) • {selectedIds.size} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set(filteredFiles.map((f) => f.id)))}
                      className="text-xs text-violet-300 hover:text-violet-200"
                    >
                      Select All ({filteredFiles.length})
                    </button>
                    <span className="text-slate-600">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-xs text-slate-400 hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/8 bg-[#0D101B]/80 divide-y divide-white/5 max-h-64 overflow-y-auto">
                  {filteredFiles.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">No matching files found in vault.</div>
                  ) : (
                    <>
                      {filteredFiles.slice(0, listLimit).map((file) => {
                        const checked = selectedIds.has(file.id);
                        return (
                          <label
                            key={file.id}
                            className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition ${
                              checked ? 'bg-violet-500/10' : 'hover:bg-white/4'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleId(file.id)}
                                className="w-4 h-4 rounded accent-violet-500"
                              />
                              {file.file_type === 'image' && filteredFiles.length <= 400 ? (
                                <img
                                  src={`pv-media://thumb/${file.id}`}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  className="w-9 h-9 rounded-lg object-cover bg-slate-900 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-slate-800/80 flex items-center justify-center shrink-0">
                                  <FileIcon type={file.file_type} />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-white truncate">{file.original_name}</p>
                                <p className="text-[11px] text-slate-500 truncate">{file.original_path}</p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs text-slate-300">{formatBytes(file.file_size)}</p>
                              <p className="text-[10px] text-slate-500">{formatRelativeTime(file.hidden_at || file.created_at)}</p>
                            </div>
                          </label>
                        );
                      })}
                      {filteredFiles.length > listLimit && (
                        <div className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setListLimit((l) => l + 150)}
                            className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                          >
                            Show +{Math.min(150, filteredFiles.length - listLimit)} more ({filteredFiles.length - listLimit} remaining)
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}

            {step === 'confirm' && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-cyan-500/10 border border-cyan-500/30 p-4 flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-white">Authenticate Restoration</h3>
                    <p className="text-xs text-slate-300 mt-1">
                      Your files will be decrypted and restored to your selected location.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Confirm Master Password to Export ({selectedArray.length} file{selectedArray.length === 1 ? '' : 's'})
                  </label>
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Enter master password"
                    className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                    autoFocus
                  />
                  {authError && <p className="text-xs text-rose-400 mt-1.5">{authError}</p>}
                </div>
              </div>
            )}

            {step === 'restoring' && (
              <div className="py-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center mx-auto animate-pulse">
                  <Lock className="w-7 h-7 text-cyan-300" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-white">Decrypting & Verifying Checksums...</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Restored {progressInfo.completed ?? (progressInfo.index || 0)} of{' '}
                    {progressInfo.totalCount || selectedArray.length}
                  </p>
                </div>
                <div className="max-w-md mx-auto">
                  <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all duration-150"
                      style={{ width: `${progressInfo.percent || 0}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs mt-2">
                    <span className="text-cyan-300 font-semibold">{progressInfo.percent || 0}%</span>
                    <span className="text-slate-400">
                      {progressInfo.restoredCount || 0} exported • {progressInfo.failedCount || 0} failed
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => vaultApi.cancelBatch()}
                  className="px-4 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-xs font-semibold text-rose-200 transition"
                >
                  Cancel Remaining Export
                </button>
              </div>
            )}

            {step === 'conflicts' && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-white">Destination Filename Conflict</h3>
                    <p className="text-xs text-slate-300 mt-1">
                      {conflicts.length} file(s) already exist at the destination. Choose how to resolve all conflicts safely:
                    </p>
                  </div>
                </div>
                <div className="rounded-xl bg-[#0D101B] border border-white/8 divide-y divide-white/5 max-h-40 overflow-y-auto">
                  {conflicts.slice(0, 80).map((c) => (
                    <div key={c.fileId} className="px-4 py-2 text-xs text-slate-300 truncate">
                      {c.existingPath}
                    </div>
                  ))}
                  {conflicts.length > 80 && (
                    <div className="px-4 py-2 text-xs text-slate-400">...and {conflicts.length - 80} more</div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => executeRestore(conflicts.map((c) => c.fileId), 'skip')}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200"
                  >
                    Skip Conflicts
                  </button>
                  <button
                    type="button"
                    onClick={() => executeRestore(conflicts.map((c) => c.fileId), 'rename')}
                    className="px-4 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white"
                  >
                    Auto-Rename All
                  </button>
                  <button
                    type="button"
                    onClick={() => executeRestore(conflicts.map((c) => c.fileId), 'overwrite')}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                  >
                    Overwrite All
                  </button>
                </div>
              </div>
            )}

            {step === 'done' && (
              <div className="py-6 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7 text-emerald-400" />
                </div>
                <h3 className="font-display text-lg font-bold text-white">
                  {results.restored.length} File(s) Restored
                </h3>
                {results.failed.length > 0 && (
                  <p className="text-xs text-rose-400">{results.failed.length} file(s) failed verification.</p>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-white/8 flex items-center justify-between gap-3 bg-[#0D101B]/60">
            {step === 'select' && (
              <>
                <span className="text-xs text-slate-400">
                  {removeFromVault ? 'Encrypted vault copy will be removed after restore' : 'Encrypted copy stays safe in vault'}
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!files.length}
                    onClick={() => {
                      setSelectedIds(new Set(files.map((f) => f.id)));
                      setStep('confirm');
                    }}
                    className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-slate-200 disabled:opacity-40"
                  >
                    Restore All
                  </button>
                  <button
                    type="button"
                    disabled={!selectedIds.size}
                    onClick={() => setStep('confirm')}
                    className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Restore Selected ({selectedIds.size})
                  </button>
                </div>
              </>
            )}

            {step === 'confirm' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-slate-200"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!authPassword}
                  onClick={() => executeRestore(selectedArray)}
                  className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white disabled:opacity-40"
                >
                  Decrypt & Restore
                </button>
              </>
            )}

            {(step === 'done' || step === 'conflicts') && (
              <div className="w-full flex justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
