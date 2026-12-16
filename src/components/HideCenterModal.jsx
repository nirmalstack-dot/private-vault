import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  UploadCloud,
  FolderPlus,
  FileImage,
  FileVideo,
  FileText,
  ShieldCheck,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  CopyCheck,
  RefreshCw,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { vaultApi } from '../services/vaultApi';
import { formatBytes } from '../utils/format';

export default function HideCenterModal() {
  const {
    hideModalOpen,
    setHideModalOpen,
    hideInitialPaths,
    setHideInitialPaths,
    folders,
    refreshVaultData,
    notify,
  } = useVault();

  const [candidates, setCandidates] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [step, setStep] = useState('select'); // 'select' | 'confirm-hide' | 'encrypting' | 'confirm-remove' | 'done'
  const [progressInfo, setProgressInfo] = useState({ fileName: '', percent: 0, index: 0, totalCount: 0 });
  const [stagedRecords, setStagedRecords] = useState([]);
  const [failedItems, setFailedItems] = useState([]);
  const [removalResults, setRemovalResults] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [listLimit, setListLimit] = useState(80);
  const [removingOriginals, setRemovingOriginals] = useState(false);

  useEffect(() => {
    if (!hideModalOpen) return;
    if (hideInitialPaths && hideInitialPaths.length > 0) {
      vaultApi
        .inspectPaths(hideInitialPaths)
        .then((items) => {
          setCandidates((prev) => {
            const existing = new Set(prev.map((p) => p.path));
            return [...prev, ...items.filter((i) => !existing.has(i.path))];
          });
          setHideInitialPaths([]);
        })
        .catch(() => {});
    }
  }, [hideModalOpen, hideInitialPaths, setHideInitialPaths]);

  useEffect(() => {
    const unsub = vaultApi.onProgress((p) => {
      if (p.operation === 'hide' || p.operation === 'remove-source') {
        setProgressInfo(p);
      }
    });
    return () => unsub();
  }, []);

  if (!hideModalOpen) return null;

  const closeModal = () => {
    if (step === 'encrypting' || removingOriginals) return;
    setCandidates([]);
    setStagedRecords([]);
    setFailedItems([]);
    setRemovalResults([]);
    setListLimit(80);
    setStep('select');
    setHideModalOpen(false);
  };

  const handleBrowseFiles = async (foldersOnly = false) => {
    try {
      const items = await vaultApi.pickFiles({ foldersOnly });
      if (!items.length) return;
      setCandidates((prev) => {
        const existing = new Set(prev.map((p) => p.path));
        const merged = [...prev, ...items.filter((i) => !existing.has(i.path))];
        return merged;
      });
    } catch (err) {
      notify('error', 'Selection Error', err.message);
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    const paths = vaultApi.getPathsForDroppedFiles(e.dataTransfer.files);
    if (!paths.length) return;
    try {
      const items = await vaultApi.inspectPaths(paths);
      if (!items.length) {
        notify('warning', 'Unsupported Format', 'No supported images, videos, or documents found in dropped items.');
        return;
      }
      setCandidates((prev) => {
        const existing = new Set(prev.map((p) => p.path));
        return [...prev, ...items.filter((i) => !existing.has(i.path))];
      });
    } catch (err) {
      notify('error', 'Drop Inspection Failed', err.message);
    }
  };

  const visibleCandidates = candidates.filter((c) => filterType === 'all' || c.fileType === filterType);

  const startEncryption = async (keepOriginal = false) => {
    if (!candidates.length) return;
    setStep('encrypting');
    setProgressInfo({
      fileName: candidates[0].name,
      percent: 0,
      completed: 0,
      index: 0,
      totalCount: candidates.length,
      succeededCount: 0,
      failedCount: 0,
    });
    try {
      const res = await vaultApi.hideEncrypt({
        paths: candidates.map((c) => c.path),
        folderId: selectedFolderId || null,
        keepOriginal,
      });
      setStagedRecords(res.succeeded || []);
      setFailedItems(res.failed || []);
      await refreshVaultData();

      if (res.canceled) {
        notify('info', 'Batch Cancelled', `${res.succeeded.length} file(s) were encrypted before cancellation.`);
        if (res.succeeded.length > 0 && !keepOriginal) {
          setStep('confirm-remove');
        } else {
          setStep('select');
        }
        return;
      }

      if (keepOriginal) {
        notify('success', 'Files Encrypted', `${res.succeeded.length} file(s) encrypted in PrivateVault.`);
        setStep('done');
      } else if (res.succeeded.length > 0) {
        setStep('confirm-remove');
      } else {
        notify('error', 'Encryption Failed', res.failed?.[0]?.error || 'No files could be encrypted.');
        setStep('select');
      }
    } catch (err) {
      notify('error', 'Encryption Error', err.message);
      setStep('select');
    }
  };

  const confirmRemoveOriginals = async (targetIds = null) => {
    const ids = targetIds || stagedRecords.map((r) => r.id);
    if (!ids.length) return;
    setRemovingOriginals(true);
    setProgressInfo({ operation: 'remove-source', completed: 0, totalCount: ids.length, percent: 0, fileName: '' });
    try {
      const results = await vaultApi.hideConfirmRemove(ids);
      setRemovalResults(results);
      await refreshVaultData();
      const allOk = results.every((r) => r.ok);
      if (allOk) {
        notify('success', 'Files Hidden Securely', `${results.length} file(s) hidden and originals removed.`);
        setStep('done');
      } else {
        notify('warning', 'Partial Source Removal', 'Vault copies are safe, but some original files could not be removed.');
      }
    } catch (err) {
      notify('error', 'Removal Error', err.message);
    } finally {
      setRemovingOriginals(false);
    }
  };

  const keepOriginalsInstead = async () => {
    const ids = stagedRecords.map((r) => r.id);
    await vaultApi.hideKeepOriginals(ids);
    await refreshVaultData();
    notify('info', 'Originals Preserved', 'Encrypted copies remain protected inside PrivateVault.');
    setStep('done');
  };

  const TypeIcon = ({ type }) => {
    if (type === 'image') return <FileImage className="w-4 h-4 text-violet-400" />;
    if (type === 'video') return <FileVideo className="w-4 h-4 text-cyan-400" />;
    return <FileText className="w-4 h-4 text-emerald-400" />;
  };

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
              <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/35 flex items-center justify-center">
                <EyeOff className="w-4.5 h-4.5 text-violet-300" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base text-white">Hide Center — Encrypt & Protect</h2>
                <p className="text-xs text-slate-400">AES-256-GCM streaming encryption with SHA-256 verification</p>
              </div>
            </div>
            {step !== 'encrypting' && (
              <button onClick={closeModal} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Body */}
          <div className="p-6 overflow-y-auto flex-1 space-y-5">
            {step === 'select' && (
              <>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
                    isDragging
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'border-violet-500/30 bg-[#0D101B]/70 hover:border-violet-400/55'
                  }`}
                >
                  <UploadCloud className="w-9 h-9 text-violet-400 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-white">Drag & drop files or folders here</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Supports JPG, PNG, WEBP, GIF, BMP, MP4, MKV, MOV, AVI, WEBM, PDF, DOCX, XLSX, TXT
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleBrowseFiles(false)}
                      className="px-4 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white"
                    >
                      Browse Files
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBrowseFiles(true)}
                      className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-cyan-400" />
                      Browse Folder
                    </button>
                  </div>
                </div>

                {/* Controls row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    {['all', 'image', 'video', 'document'].map((t) => (
                      <button
                        key={t}
                        onClick={() => setFilterType(t)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition ${
                          filterType === t
                            ? 'bg-violet-500/25 text-violet-200 border border-violet-500/40'
                            : 'bg-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {t === 'all' ? `All (${candidates.length})` : `${t}s`}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Collection:</span>
                    <select
                      value={selectedFolderId}
                      onChange={(e) => setSelectedFolderId(e.target.value)}
                      className="px-3 py-1.5 rounded-xl obsidian-input text-xs"
                    >
                      <option value="">Root Vault (No Folder)</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.folder_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Selected File List (Windowed for 1,000+ files) */}
                {visibleCandidates.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        Showing {Math.min(listLimit, visibleCandidates.length)} of {visibleCandidates.length} selected
                      </span>
                      <button
                        type="button"
                        onClick={() => setCandidates([])}
                        className="text-rose-300 hover:text-rose-200"
                      >
                        Clear Queue
                      </button>
                    </div>
                    <div className="rounded-2xl border border-white/8 bg-[#0D101B]/80 divide-y divide-white/5 max-h-60 overflow-y-auto">
                      {visibleCandidates.slice(0, listLimit).map((item) => (
                        <div key={item.path} className="px-4 py-2.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <TypeIcon type={item.fileType} />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-100 truncate">{item.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">{item.path}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-xs text-slate-400">{formatBytes(item.size)}</span>
                            <button
                              type="button"
                              onClick={() => setCandidates((prev) => prev.filter((p) => p.path !== item.path))}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                      {visibleCandidates.length > listLimit && (
                        <div className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setListLimit((l) => l + 150)}
                            className="text-xs font-semibold text-violet-300 hover:text-violet-200"
                          >
                            Show +{Math.min(150, visibleCandidates.length - listLimit)} more ({visibleCandidates.length - listLimit} remaining)
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {step === 'confirm-hide' && (
              <div className="rounded-2xl bg-violet-500/10 border border-violet-500/30 p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-6 h-6 text-violet-300 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display font-bold text-base text-white">Confirm Hide Operation</h3>
                    <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                      Your selected files will be encrypted and stored in PrivateVault. Original files will only be removed after successful encryption and your confirmation.
                    </p>
                  </div>
                </div>
                <div className="text-xs text-slate-400 bg-[#090B12]/70 rounded-xl p-3 flex items-center justify-between">
                  <span>Selected items: <strong className="text-white">{candidates.length}</strong></span>
                  <span>Total size: <strong className="text-cyan-300">{formatBytes(candidates.reduce((a, b) => a + b.size, 0))}</strong></span>
                </div>
              </div>
            )}

            {step === 'encrypting' && (
              <div className="py-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-violet-500/20 border border-violet-500/40 flex items-center justify-center mx-auto animate-pulse">
                  <ShieldCheck className="w-7 h-7 text-violet-300" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-white">Encrypting with AES-256-GCM...</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Completed {progressInfo.completed ?? (progressInfo.index || 0)} of{' '}
                    {progressInfo.totalCount || candidates.length}: {progressInfo.fileName}
                  </p>
                </div>
                <div className="max-w-md mx-auto">
                  <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-150"
                      style={{ width: `${progressInfo.percent || 0}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs mt-2">
                    <span className="text-cyan-300 font-semibold">{progressInfo.percent || 0}%</span>
                    <span className="text-slate-400">
                      {progressInfo.succeededCount || 0} encrypted • {progressInfo.failedCount || 0} failed
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => vaultApi.cancelBatch()}
                  className="px-4 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-xs font-semibold text-rose-200 transition"
                >
                  Cancel Remaining Batch
                </button>
              </div>
            )}

            {step === 'confirm-remove' && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      {stagedRecords.length} File(s) Encrypted & GCM-Verified
                    </h3>
                    <p className="text-xs text-slate-300 mt-1">
                      Would you like to permanently remove the unencrypted original files from their laptop folders to complete hiding?
                    </p>
                  </div>
                </div>

                {failedItems.length > 0 && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300 space-y-1">
                    <p className="font-semibold">Failed to encrypt {failedItems.length} file(s) (originals untouched):</p>
                    {failedItems.map((f) => (
                      <p key={f.path}>• {f.fileName}: {f.error}</p>
                    ))}
                  </div>
                )}

                {removingOriginals && (
                  <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 p-3 text-xs text-violet-200 flex items-center justify-between">
                    <span>Verifying vault copies & removing originals...</span>
                    <span className="font-semibold text-cyan-300">
                      {progressInfo.completed || 0} / {progressInfo.totalCount || stagedRecords.length} ({progressInfo.percent || 0}%)
                    </span>
                  </div>
                )}

                <div className="rounded-2xl border border-white/8 bg-[#0D101B] divide-y divide-white/5 max-h-52 overflow-y-auto">
                  {stagedRecords.slice(0, listLimit).map((rec) => {
                    const remResult = removalResults.find((r) => r.fileId === rec.id);
                    return (
                      <div key={rec.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-white truncate">{rec.original_name}</p>
                          <p className="text-[11px] text-slate-500 truncate">Original: {rec.original_path}</p>
                          {remResult && !remResult.ok && (
                            <p className="text-[11px] text-amber-300 mt-0.5 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> {remResult.error}
                            </p>
                          )}
                        </div>
                        {remResult && !remResult.ok ? (
                          <button
                            type="button"
                            onClick={() => confirmRemoveOriginals([rec.id])}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 text-xs flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Retry Remove
                          </button>
                        ) : (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                            {remResult?.ok ? 'Removed' : 'Verified'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  {stagedRecords.length > listLimit && (
                    <div className="p-2.5 text-center text-[11px] text-slate-400">
                      Showing {listLimit} of {stagedRecords.length} verified files (all {stagedRecords.length} will be processed)
                    </div>
                  )}
                </div>
              </div>
            )}

            {step === 'done' && (
              <div className="py-8 text-center space-y-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7 text-emerald-400" />
                </div>
                <h3 className="font-display text-lg font-bold text-white">Operation Complete</h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  All processed files are encrypted with AES-256-GCM inside your local PrivateVault storage.
                </p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-white/8 flex items-center justify-between gap-3 bg-[#0D101B]/60">
            {step === 'select' && (
              <>
                <span className="text-xs text-slate-400">
                  {candidates.length} file(s) ready • {formatBytes(candidates.reduce((a, b) => a + b.size, 0))}
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!candidates.length}
                    onClick={() => startEncryption(true)}
                    className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-slate-200 disabled:opacity-40 flex items-center gap-1.5 transition"
                  >
                    <CopyCheck className="w-3.5 h-3.5 text-cyan-400" />
                    Import (Keep Originals)
                  </button>
                  <button
                    type="button"
                    disabled={!candidates.length}
                    onClick={() => setStep('confirm-hide')}
                    className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    Hide Selected
                  </button>
                </div>
              </>
            )}

            {step === 'confirm-hide' && (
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
                  onClick={() => startEncryption(false)}
                  className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white"
                >
                  Start Encryption
                </button>
              </>
            )}

            {step === 'confirm-remove' && (
              <>
                <button
                  type="button"
                  onClick={keepOriginalsInstead}
                  className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-slate-200"
                >
                  Keep Originals (Encrypted Copy Only)
                </button>
                <button
                  type="button"
                  onClick={() => confirmRemoveOriginals()}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition"
                >
                  Confirm & Remove Original Files
                </button>
              </>
            )}

            {step === 'done' && (
              <div className="w-full flex justify-end">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-6 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
