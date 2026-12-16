import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FolderPlus, Folder, Edit3, Trash2, ArrowLeft } from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { vaultApi } from '../../services/vaultApi';
import { formatBytes } from '../../utils/format';
import VaultBrowserView from '../../components/VaultBrowserView';

const COLORS = ['#8B5CF6', '#22D3EE', '#10B981', '#F59E0B', '#EC4899', '#3B82F6'];

export default function CollectionsPage() {
  const { folders, refreshVaultData, notify } = useVault();
  const [activeFolder, setActiveFolder] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(COLORS[0]);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await vaultApi.createFolder(newName.trim(), newColor);
      setNewName('');
      setCreateOpen(false);
      await refreshVaultData();
      notify('success', 'Collection Created', 'New encrypted collection ready.');
    } catch (err) {
      notify('error', 'Failed to Create Collection', err.message);
    }
  };

  const handleRename = async (e) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      await vaultApi.renameFolder(renameTarget.id, renameValue.trim());
      setRenameTarget(null);
      await refreshVaultData();
      notify('success', 'Collection Renamed', 'Folder updated.');
    } catch (err) {
      notify('error', 'Rename Error', err.message);
    }
  };

  const handleDelete = async (folder, e) => {
    e.stopPropagation();
    await vaultApi.deleteFolder(folder.id);
    await refreshVaultData();
    notify('info', 'Collection Deleted', 'Files were safely kept in Root Vault.');
  };

  if (activeFolder) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => setActiveFolder(null)}
          className="inline-flex items-center gap-2 text-xs font-semibold text-violet-300 hover:text-violet-200"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Collections
        </button>
        <VaultBrowserView
          title={activeFolder.folder_name}
          subtitle="Encrypted files inside this collection"
          initialFolderId={activeFolder.id}
        />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5 max-w-[1600px] mx-auto"
    >
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Smart Collections</h1>
          <p className="text-xs text-slate-400 mt-1">Organize encrypted photos, videos, and documents into private folders.</p>
        </div>
        <button
          onClick={() => setCreateOpen(true)}
          className="px-4 py-2.5 rounded-xl btn-vault-primary text-xs font-semibold text-white flex items-center gap-2"
        >
          <FolderPlus className="w-4 h-4" />
          New Collection
        </button>
      </div>

      {folders.length === 0 ? (
        <div className="obsidian-card rounded-3xl p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center mx-auto">
            <Folder className="w-7 h-7 text-violet-300" />
          </div>
          <h3 className="font-display text-lg font-bold text-white">No Collections Yet</h3>
          <p className="text-xs text-slate-400">Create collections to categorize your hidden and encrypted files.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {folders.map((folder) => (
            <div
              key={folder.id}
              onClick={() => setActiveFolder(folder)}
              className="obsidian-card obsidian-card-hover rounded-2xl p-5 cursor-pointer flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center border"
                  style={{
                    backgroundColor: `${folder.color || '#8B5CF6'}22`,
                    borderColor: `${folder.color || '#8B5CF6'}55`,
                  }}
                >
                  <Folder className="w-6 h-6" style={{ color: folder.color || '#8B5CF6' }} />
                </div>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => {
                      setRenameTarget(folder);
                      setRenameValue(folder.folder_name);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={(e) => handleDelete(folder, e)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <h3 className="font-display font-bold text-base text-white truncate">{folder.folder_name}</h3>
                <p className="text-xs text-slate-400 mt-1">
                  {folder.file_count} file(s) • {formatBytes(folder.total_size)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md obsidian-card rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-white">Create New Collection</h3>
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Collection Name</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Personal Documents"
                className="w-full px-3.5 py-2.5 rounded-xl obsidian-input text-sm"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-2">Accent Color</label>
              <div className="flex items-center gap-2.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    className={`w-7 h-7 rounded-full transition ${newColor === c ? 'ring-2 ring-white scale-110' : ''}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/8 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white">
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleRename} className="w-full max-w-md obsidian-card rounded-2xl p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-white">Rename Collection</h3>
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
              <button type="submit" className="px-5 py-2 rounded-xl btn-vault-primary text-xs font-semibold text-white">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
