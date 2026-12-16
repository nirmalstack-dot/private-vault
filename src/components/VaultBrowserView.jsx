import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  EyeOff,
  RotateCcw,
  Star,
  Trash2,
  FolderInput,
  Edit3,
  Play,
  FileText,
  Image as ImageIcon,
  Video,
  CheckSquare,
  Square,
  AlertTriangle,
  RefreshCw,
  UploadCloud,
  Sparkles,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { vaultApi } from '../services/vaultApi';
import { FILE_STATUS_BADGE, formatBytes, formatDuration, formatRelativeTime } from '../utils/format';
import MediaViewerModal from './MediaViewerModal';

export default function VaultBrowserView({
  title,
  subtitle,
  fileType = 'all',
  favoritesOnly = false,
  includeTrashed = false,
  initialFolderId = '',
  showHideActions = true,
}) {
  const {
    searchQuery,
    folders,
    privacyMode,
    openHideCenter,
    openRestoreCenter,
    refreshVaultData,
    refreshTick,
    notify,
  } = useVault();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState('newest');
  const [folderFilter, setFolderFilter] = useState(initialFolderId);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [viewerIndex, setViewerIndex] = useState(-1);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [moveFolderId, setMoveFolderId] = useState('');
  const [draggingOver, setDraggingOver] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const loadMoreRef = useRef(null);

  useEffect(() => {
    setFolderFilter(initialFolderId);
  }, [initialFolderId]);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const list = await vaultApi.listFiles({
        fileType,
        favoritesOnly,
        includeTrashed,
        folderId: folderFilter || null,
        search: searchQuery,
        sortBy,
      });
      setItems(list);
    } catch (err) {
      notify('error', 'Failed to load files', err.message);
    } finally {
      setLoading(false);
    }
  }, [fileType, favoritesOnly, includeTrashed, folderFilter, searchQuery, sortBy, notify]);

  useEffect(() => {
    setVisibleLimit(60);
    loadFiles();
  }, [loadFiles, refreshTick]);

  useEffect(() => {
    if (!loadMoreRef.current || visibleLimit >= items.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleLimit((prev) => Math.min(items.length, prev + 60));
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [visibleLimit, items.length]);

  const toggleSelect = (id, e) => {
    if (e) e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleFavorite = async (id, e) => {
    if (e) e.stopPropagation();
    await vaultApi.toggleFavorite(id);
    await refreshVaultData();
  };

  const handleTrashSelected = async (ids) => {
    await vaultApi.trashFiles(ids);
    setSelectedIds(new Set());
    await refreshVaultData();
    notify('info', 'Moved to Trash', `${ids.length} item(s) moved to Trash.`);
  };

  const handleRestoreFromTrash = async (ids) => {
    await vaultApi.restoreFromTrash(ids);
    setSelectedIds(new Set());
    await refreshVaultData();
    notify('success', 'Restored to Vault', `${ids.length} item(s) restored from Trash.`);
  };

  const handleDeletePermanent = async (ids) => {
    await vaultApi.deletePermanent(ids);
    setSelectedIds(new Set());
    await refreshVaultData();
    notify('info', 'Deleted Permanently', `${ids.length} encrypted file(s) removed permanently.`);
  };

  const handleRetrySourceRemoval = async (fileId, e) => {
    e.stopPropagation();
    const res = await vaultApi.hideConfirmRemove([fileId]);
    await refreshVaultData();
    if (res?.[0]?.ok) {
      notify('success', 'Original Removed', 'Source file removed after vault verification.');
    } else {
      notify('warning', 'Source Removal Blocked', res?.[0]?.error || 'File may be in use by another app.');
    }
  };

  const submitRename = async (e) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    await vaultApi.renameFile(renameTarget.id, renameValue.trim());
    setRenameTarget(null);
    await refreshVaultData();
    notify('success', 'File Renamed', 'Vault metadata updated.');
  };

  const handleMoveToFolder = async () => {
    if (!selectedIds.size) return;
    await vaultApi.moveFilesToFolder([...selectedIds], moveFolderId || null);
    setSelectedIds(new Set());
    await refreshVaultData();
    notify('success', 'Moved', 'Updated collection assignment.');
  };

  const handleDropFiles = (e) => {
    e.preventDefault();
    setDraggingOver(false);
    if (includeTrashed) return;
    const paths = vaultApi.getPathsForDroppedFiles(e.dataTransfer.files);
    if (paths.length) openHideCenter(paths);
  };

  const pendingRemovalCount = items.filter((i) => i.status === 'SOURCE_REMOVAL_PENDING').length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      onDragOver={(e) => {
        if (includeTrashed) return;
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={() => setDraggingOver(false)}
      onDrop={handleDropFiles}
      className="space-y-5 max-w-[1600px] mx-auto relative min-h-full"
    >
      {/* Drag overlay */}
      {draggingOver && (
        <div className="fixed inset-0 z-40 bg-violet-950/60 backdrop-blur-sm border-4 border-dashed border-cyan-400 flex flex-col items-center justify-center pointer-events-none">
          <UploadCloud className="w-14 h-14 text-cyan-300 mb-3" />
          <p className="font-display text-xl font-bold text-white">Drop Files to Encrypt & Hide in PrivateVault</p>
        </div>
      )}

      {/* Header + Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white tracking-tight">{title}</h1>
          <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!includeTrashed && (
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              className="px-3 py-2 rounded-xl obsidian-input text-xs"
            >
              <option value="">All Collections</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.folder_name}
                </option>
              ))}
            </select>
          )}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-3 py-2 rounded-xl obsidian-input text-xs"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="name_asc">Name (A-Z)</option>
            <option value="name_desc">Name (Z-A)</option>
            <option value="size_desc">Largest First</option>
          </select>

          {showHideActions && !includeTrashed && (
            <>
              <button
                onClick={() => openHideCenter([])}
                className="px-4 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Hide Files
              </button>
              <button
                onClick={() => openRestoreCenter([...selectedIds])}
                className="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Unhide / Restore
              </button>
            </>
          )}
        </div>
      </div>

      {/* Warning banner for files pending source removal */}
      {pendingRemovalCount > 0 && !includeTrashed && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>{pendingRemovalCount}</strong> encrypted file(s) still have unremoved originals on your laptop.
            </span>
          </div>
          <button
            onClick={async () => {
              const ids = items.filter((i) => i.status === 'SOURCE_REMOVAL_PENDING').map((i) => i.id);
              await vaultApi.hideConfirmRemove(ids);
              await refreshVaultData();
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-xs font-semibold text-amber-200 flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3 h-3" /> Retry Removal
          </button>
        </div>
      )}

      {/* Multi-Select Batch Action Bar */}
      {selectedIds.size > 0 && (
        <div className="obsidian-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-violet-500/40">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-bold text-violet-300">{selectedIds.size} selected</span>
            <button onClick={() => setSelectedIds(new Set(items.map((i) => i.id)))} className="text-slate-300 hover:text-white">
              Select All
            </button>
            <button onClick={() => setSelectedIds(new Set())} className="text-slate-400 hover:text-white">
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {includeTrashed ? (
              <>
                <button
                  onClick={() => handleRestoreFromTrash([...selectedIds])}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-xs font-semibold text-emerald-200 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore to Vault
                </button>
                <button
                  onClick={() => handleDeletePermanent([...selectedIds])}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Permanently
                </button>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <select
                    value={moveFolderId}
                    onChange={(e) => setMoveFolderId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl obsidian-input text-xs"
                  >
                    <option value="">Move to Collection...</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.folder_name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleMoveToFolder}
                    className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs text-slate-200 flex items-center gap-1"
                  >
                    <FolderInput className="w-3.5 h-3.5" /> Apply
                  </button>
                </div>

                <button
                  onClick={() => openRestoreCenter([...selectedIds])}
                  className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-xs font-semibold text-cyan-200 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore / Export
                </button>
                <button
                  onClick={() => handleTrashSelected([...selectedIds])}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-200 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Trash
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Grid / Empty State */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-52 rounded-2xl bg-white/5 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="obsidian-card rounded-3xl p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center mx-auto">
            <Sparkles className="w-7 h-7 text-violet-300" />
          </div>
          <h3 className="font-display text-lg font-bold text-white">
            {includeTrashed ? 'Trash is Empty' : 'No Protected Files Here Yet'}
          </h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {includeTrashed
              ? 'Deleted items appear here before permanent removal.'
              : 'Drag and drop files here or click Hide Files to encrypt your photos, videos, or documents with AES-256-GCM.'}
          </p>
          {!includeTrashed && showHideActions && (
            <button
              onClick={() => openHideCenter([])}
              className="mt-2 px-5 py-2.5 rounded-xl btn-vault-primary text-xs font-semibold text-white inline-flex items-center gap-2"
            >
              <EyeOff className="w-4 h-4" /> Hide Your First File
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {items.slice(0, visibleLimit).map((file, idx) => {
            const isSelected = selectedIds.has(file.id);
            const statusCfg = FILE_STATUS_BADGE[file.status] || FILE_STATUS_BADGE.ENCRYPTED;
            return (
              <div
                key={file.id}
                onClick={() => (includeTrashed ? toggleSelect(file.id) : setViewerIndex(idx))}
                className={`group obsidian-card obsidian-card-hover rounded-2xl overflow-hidden cursor-pointer flex flex-col ${
                  isSelected ? 'ring-2 ring-violet-500 border-violet-400' : ''
                }`}
              >
                {/* Media Preview Thumbnail Area */}
                <div className="relative aspect-[4/3] bg-[#0B0D16] overflow-hidden flex items-center justify-center">
                  {file.file_type === 'image' ? (
                    <img
                      src={`pv-media://thumb/${file.id}`}
                      alt={file.original_name}
                      loading="lazy"
                      decoding="async"
                      className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                        privacyMode ? 'blur-xl scale-110' : ''
                      }`}
                    />
                  ) : file.file_type === 'video' ? (
                    <>
                      {file.thumbnail_path ? (
                        <img
                          src={`pv-media://thumb/${file.id}`}
                          alt={file.original_name}
                          loading="lazy"
                          decoding="async"
                          className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                            privacyMode ? 'blur-xl' : ''
                          }`}
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-cyan-300/70">
                          <Video className="w-10 h-10" />
                          <span className="text-[10px] uppercase tracking-wider font-semibold">Encrypted Video</span>
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/40 transition">
                        <div className="w-11 h-11 rounded-full bg-violet-600/90 border border-white/25 flex items-center justify-center shadow-lg">
                          <Play className="w-5 h-5 text-white ml-0.5" fill="white" />
                        </div>
                      </div>
                      {file.duration > 0 && (
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-mono text-white">
                          {formatDuration(file.duration)}
                        </span>
                      )}
                    </>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-12 h-12 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center">
                        <FileText className="w-6 h-6 text-violet-300" />
                      </div>
                      <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                        {file.original_extension.replace('.', '')}
                      </span>
                    </div>
                  )}

                  {/* Select checkbox */}
                  <button
                    onClick={(e) => toggleSelect(file.id, e)}
                    className={`absolute top-2.5 left-2.5 p-1 rounded-lg backdrop-blur-md transition ${
                      isSelected
                        ? 'bg-violet-600 text-white'
                        : 'bg-black/45 text-slate-200 opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                  </button>

                  {/* Favorite star */}
                  {!includeTrashed && (
                    <button
                      onClick={(e) => handleToggleFavorite(file.id, e)}
                      className={`absolute top-2.5 right-2.5 p-1.5 rounded-lg backdrop-blur-md transition ${
                        file.is_favorite
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'bg-black/45 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-amber-300'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" fill={file.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  )}
                </div>

                {/* Card Meta Footer */}
                <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <p
                      className={`text-xs font-semibold text-white truncate ${privacyMode ? 'blur-[4px]' : ''}`}
                      title={file.original_name}
                    >
                      {file.original_name}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                      <span>{formatBytes(file.file_size)}</span>
                      <span>{formatRelativeTime(file.created_at)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${statusCfg.cls}`}>
                      {statusCfg.label}
                    </span>

                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {file.status === 'SOURCE_REMOVAL_PENDING' && (
                        <button
                          onClick={(e) => handleRetrySourceRemoval(file.id, e)}
                          title="Retry removing original source file"
                          className="p-1 rounded-lg text-amber-300 hover:bg-amber-500/15"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {!includeTrashed ? (
                        <>
                          <button
                            onClick={() => {
                              setRenameTarget(file);
                              setRenameValue(file.original_name);
                            }}
                            title="Rename"
                            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => openRestoreCenter([file.id])}
                            title="Unhide / Export"
                            className="p-1 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-cyan-500/10"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleTrashSelected([file.id])}
                            title="Move to Trash"
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => handleRestoreFromTrash([file.id])}
                            title="Restore to Vault"
                            className="p-1 rounded-lg text-emerald-300 hover:bg-emerald-500/15"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeletePermanent([file.id])}
                            title="Delete Permanently"
                            className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && items.length > visibleLimit && (
        <div ref={loadMoreRef} className="pt-2 pb-4 flex items-center justify-center gap-3">
          <span className="text-xs text-slate-400">
            Showing {visibleLimit} of {items.length} files
          </span>
          <button
            type="button"
            onClick={() => setVisibleLimit((v) => Math.min(items.length, v + 120))}
            className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-violet-200 transition"
          >
            Load +120 More
          </button>
          <button
            type="button"
            onClick={() => setVisibleLimit(items.length)}
            className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-300 transition"
          >
            Show All
          </button>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={submitRename} className="w-full max-w-md obsidian-card rounded-2xl p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-white">Rename Encrypted File</h3>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-4 py-2 rounded-xl bg-white/8 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white">
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      <MediaViewerModal
        items={items}
        activeIndex={viewerIndex}
        onClose={() => setViewerIndex(-1)}
        onChangeIndex={setViewerIndex}
        onRefresh={refreshVaultData}
      />
    </motion.div>
  );
}
