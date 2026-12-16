import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Files,
  Image as ImageIcon,
  Video,
  FileText,
  HardDrive,
  ShieldCheck,
  UploadCloud,
  EyeOff,
  RotateCcw,
  FolderPlus,
  ArrowRight,
  Lock,
  Sparkles,
  Zap,
  Layers,
  BarChart3,
  CheckCircle2,
  FolderOpen,
  KeyRound,
  MoreVertical,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { vaultApi } from '../../services/vaultApi';
import { formatBytes, formatRelativeTime } from '../../utils/format';
import { VaultDoorIllustration } from '../../components/VaultBrandLogo';
import MediaViewerModal from '../../components/MediaViewerModal';

function StorageDonut({ stats, quotaBytes }) {
  const totalPlain = Math.max(1, stats.totalPlainBytes || 0);
  const imgPct = stats.totalPlainBytes ? Math.round((stats.imageBytes / totalPlain) * 100) : 0;
  const vidPct = stats.totalPlainBytes ? Math.round((stats.videoBytes / totalPlain) * 100) : 0;
  const docPct = stats.totalPlainBytes ? Math.max(0, 100 - imgPct - vidPct) : 0;
  const usedPct = Math.min(100, Math.round(((stats.totalEncryptedBytes || 0) / Math.max(1, quotaBytes)) * 100));

  const r = 44;
  const circ = 2 * Math.PI * r;
  const imgLen = stats.totalPlainBytes ? (imgPct / 100) * circ : circ * 0.34;
  const vidLen = stats.totalPlainBytes ? (vidPct / 100) * circ : circ * 0.33;
  const docLen = stats.totalPlainBytes ? (docPct / 100) * circ : circ * 0.33;

  return (
    <div className="flex items-center justify-between gap-4 pt-2">
      <div className="relative w-28 h-28 shrink-0">
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
          <circle cx="55" cy="55" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="12" />
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="#8B5CF6"
            strokeWidth="12"
            strokeDasharray={`${imgLen} ${circ}`}
            strokeDashoffset={0}
            strokeLinecap="round"
            opacity={stats.totalPlainBytes ? 1 : 0.3}
          />
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="#22D3EE"
            strokeWidth="12"
            strokeDasharray={`${vidLen} ${circ}`}
            strokeDashoffset={-imgLen}
            strokeLinecap="round"
            opacity={stats.totalPlainBytes ? 1 : 0.25}
          />
          <circle
            cx="55"
            cy="55"
            r={r}
            fill="none"
            stroke="#F59E0B"
            strokeWidth="12"
            strokeDasharray={`${docLen} ${circ}`}
            strokeDashoffset={-(imgLen + vidLen)}
            strokeLinecap="round"
            opacity={stats.totalPlainBytes ? 1 : 0.2}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display font-extrabold text-lg text-white leading-none">{usedPct}%</span>
          <span className="text-[10px] text-slate-400 mt-0.5">Used</span>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
            Images
          </span>
          <span className="font-semibold text-white">{imgPct}%</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
            Videos
          </span>
          <span className="font-semibold text-white">{vidPct}%</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-slate-300">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
            Documents
          </span>
          <span className="font-semibold text-white">{docPct}%</span>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const {
    dashboardData,
    openHideCenter,
    openRestoreCenter,
    privacyMode,
    togglePrivacyMode,
    lockVault,
    refreshVaultData,
    notify,
  } = useVault();

  const navigate = useNavigate();
  const [draggingOver, setDraggingOver] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(-1);

  const stats = dashboardData?.stats || {
    totalFiles: 0,
    totalImages: 0,
    totalVideos: 0,
    totalDocuments: 0,
    totalPlainBytes: 0,
    totalEncryptedBytes: 0,
    imageBytes: 0,
    videoBytes: 0,
    documentBytes: 0,
    pendingSourceRemoval: 0,
  };
  const quotaBytes = dashboardData?.quotaBytes || 25 * 1024 * 1024 * 1024;
  const recentFiles = dashboardData?.recentFiles || [];
  const recentActivity = dashboardData?.recentActivity || [];

  const handleQuickDrop = (e) => {
    e.preventDefault();
    setDraggingOver(false);
    const paths = vaultApi.getPathsForDroppedFiles(e.dataTransfer.files);
    if (paths.length) {
      openHideCenter(paths);
    }
  };

  const handleQuickBrowse = async () => {
    try {
      const picked = await vaultApi.pickFiles({ foldersOnly: false });
      if (picked.length) {
        openHideCenter(picked.map((p) => p.path));
      }
    } catch (err) {
      notify('error', 'Browse Error', err.message);
    }
  };

  const kpis = [
    {
      label: 'Total Files',
      value: stats.totalFiles,
      icon: Files,
      badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
      route: '/vault',
    },
    {
      label: 'Images',
      value: stats.totalImages,
      icon: ImageIcon,
      badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      route: '/photos',
    },
    {
      label: 'Videos',
      value: stats.totalVideos,
      icon: Video,
      badge: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      route: '/videos',
    },
    {
      label: 'Documents',
      value: stats.totalDocuments,
      icon: FileText,
      badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      route: '/documents',
    },
    {
      label: 'Encrypted Storage',
      value: formatBytes(stats.totalEncryptedBytes),
      subValue: `/ ${formatBytes(quotaBytes)}`,
      icon: HardDrive,
      badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      route: '/settings',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="space-y-5 max-w-[1600px] mx-auto"
    >
      {/* Hero Banner with 3D Vault Door Graphic & Security Health */}
      <div className="relative overflow-hidden rounded-3xl obsidian-card p-6 lg:p-7">
        {/* Ambient wave glow behind vault */}
        <div className="absolute right-12 -top-10 w-96 h-72 bg-gradient-to-br from-violet-600/25 via-purple-500/15 to-cyan-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white tracking-tight leading-tight">
              Your{' '}
              <span className="bg-gradient-to-r from-violet-400 via-purple-300 to-fuchsia-400 bg-clip-text text-transparent">
                private world
              </span>
              , protected.
            </h1>
            <p className="text-sm text-slate-300/90">
              Everything you love, securely stored in one place.
            </p>
          </div>

          <div className="flex items-center gap-5 self-end lg:self-center">
            <div className="hidden xl:block -my-12">
              <VaultDoorIllustration compact />
            </div>

            <div className="obsidian-card rounded-2xl px-4 py-3.5 border-emerald-500/25 flex items-center gap-3.5 min-w-[205px]">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-medium">Security Health</p>
                <p className="font-display text-xl font-extrabold text-white leading-tight">
                  {stats.pendingSourceRemoval > 0 ? 'Attention' : '100%'}
                </p>
                <p className="text-[11px] text-emerald-400 font-medium">
                  {stats.pendingSourceRemoval > 0
                    ? `${stats.pendingSourceRemoval} original pending removal`
                    : 'All systems secure'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 5 KPI Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              onClick={() => navigate(kpi.route)}
              className="obsidian-card obsidian-card-hover rounded-2xl p-4 flex items-center gap-3.5 text-left"
            >
              <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${kpi.badge}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-400 truncate">{kpi.label}</p>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <p className="font-display text-xl font-extrabold text-white truncate">{kpi.value}</p>
                  {kpi.subValue && <span className="text-[11px] text-slate-400 shrink-0">{kpi.subValue}</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Middle Analytical & Action Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Storage Distribution Donut */}
        <div className="lg:col-span-3 obsidian-card rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-sm text-white">Storage Distribution</h2>
            <span className="text-[11px] px-2 py-0.5 rounded-lg bg-white/6 text-slate-300">Vault Quota</span>
          </div>
          <StorageDonut stats={stats} quotaBytes={quotaBytes} />
        </div>

        {/* Recent Files */}
        <div className="lg:col-span-4 obsidian-card rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-bold text-sm text-white">Recent Files</h2>
            <button
              onClick={() => navigate('/recent')}
              className="text-xs text-violet-300 hover:text-violet-200 flex items-center gap-1"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {recentFiles.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-slate-500">
              <p>No encrypted files yet.</p>
              <p className="mt-1">Drop files in Quick Import to protect them.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentFiles.slice(0, 3).map((file, idx) => (
                <div
                  key={file.id}
                  onClick={() => setViewerIndex(idx)}
                  className="flex items-center justify-between gap-3 p-2 rounded-xl bg-white/4 hover:bg-white/8 cursor-pointer transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {file.file_type === 'image' ? (
                      <img
                        src={`pv-media://thumb/${file.id}`}
                        alt=""
                        className={`w-10 h-10 rounded-lg object-cover bg-slate-900 shrink-0 ${
                          privacyMode ? 'blur-md' : ''
                        }`}
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-violet-500/15 border border-violet-500/25 flex items-center justify-center shrink-0">
                        {file.file_type === 'video' ? (
                          <Video className="w-4 h-4 text-cyan-300" />
                        ) : (
                          <FileText className="w-4 h-4 text-violet-300" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className={`text-xs font-semibold text-white truncate ${privacyMode ? 'blur-[4px]' : ''}`}>
                        {file.original_name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatBytes(file.file_size)} • {formatRelativeTime(file.created_at)}
                      </p>
                    </div>
                  </div>
                  <MoreVertical className="w-4 h-4 text-slate-500 shrink-0" />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Actions & Recent Activity */}
        <div className="lg:col-span-3 obsidian-card rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-sm text-white">Quick Actions</h2>
            <span className="text-[11px] text-cyan-300">{recentActivity.length} events</span>
          </div>
          <div className="space-y-2">
            <button
              onClick={() => openHideCenter([])}
              className="w-full p-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 flex items-center gap-3 text-left transition"
            >
              <div className="w-8 h-8 rounded-lg bg-violet-500/25 flex items-center justify-center shrink-0">
                <EyeOff className="w-4 h-4 text-violet-200" />
              </div>
              <div>
                <p className="text-xs font-semibold text-white">Hide Files</p>
                <p className="text-[10px] text-slate-400">Encrypt & Secure</p>
              </div>
            </button>
            <button
              onClick={() => openRestoreCenter([])}
              className="w-full p-2.5 rounded-xl bg-cyan-500/12 hover:bg-cyan-500/20 border border-cyan-500/25 flex items-center gap-3 text-left transition"
            >
              <div className="w-8 h-8 rounded-lg bg-cyan-500/20 flex items-center justify-center shrink-0">
                <RotateCcw className="w-4 h-4 text-cyan-300" />
              </div>
              <div>
                <p className="text-xs font-semibold text-white">Unhide Files</p>
                <p className="text-[10px] text-slate-400">Restore Your Files</p>
              </div>
            </button>
            <button
              onClick={() => navigate('/collections')}
              className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/8 flex items-center gap-3 text-left transition"
            >
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                <FolderPlus className="w-4 h-4 text-slate-200" />
              </div>
              <div>
                <p className="text-xs font-semibold text-white">Add to Collection</p>
                <p className="text-[10px] text-slate-400">Organize Encrypted Folders</p>
              </div>
            </button>
          </div>
        </div>

        {/* Quick Import Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingOver(true);
          }}
          onDragLeave={() => setDraggingOver(false)}
          onDrop={handleQuickDrop}
          className={`lg:col-span-2 obsidian-card rounded-2xl p-4 flex flex-col items-center justify-center text-center border-dashed border-2 transition ${
            draggingOver
              ? 'border-cyan-400 bg-cyan-500/10'
              : 'border-violet-500/40 hover:border-violet-400/70'
          }`}
        >
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/20 border border-violet-400/35 flex items-center justify-center mb-2.5">
            <UploadCloud className="w-5 h-5 text-cyan-300" />
          </div>
          <p className="text-xs font-semibold text-white">Drag & Drop Files Here</p>
          <p className="text-[11px] text-slate-400 my-1">or</p>
          <button
            onClick={handleQuickBrowse}
            className="w-full py-2 px-3 rounded-xl btn-vault-primary text-xs font-semibold text-white"
          >
            Browse Files
          </button>
        </div>
      </div>

      {/* Hide & Unhide Process Flow Visual Cards (Interactive) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div
          onClick={() => openHideCenter([])}
          className="obsidian-card obsidian-card-hover rounded-2xl p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <h3 className="font-display font-bold text-sm text-white">Hide Process Flow</h3>
            </div>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-200 border border-violet-500/35 font-semibold">
              HIDE PROCESS
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { step: 1, title: 'Select Files', sub: 'Photos / Videos / Docs', icon: FolderOpen, cls: 'text-violet-300 bg-violet-500/15' },
              { step: 2, title: 'Encrypt Files', sub: 'AES-256-GCM', icon: ShieldCheck, cls: 'text-cyan-300 bg-cyan-500/15' },
              { step: 3, title: 'Move to Vault', sub: 'Verified Storage', icon: Lock, cls: 'text-purple-300 bg-purple-500/15' },
              { step: 4, title: 'Confirm Hide', sub: 'Remove Original', icon: CheckCircle2, cls: 'text-emerald-300 bg-emerald-500/15' },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.step} className="rounded-xl bg-[#0D101B]/80 border border-white/6 p-2.5 flex flex-col items-center">
                  <span className="text-[10px] font-bold text-violet-300 mb-1">0{s.step}</span>
                  <div className={`w-8 h-8 rounded-lg ${s.cls} flex items-center justify-center mb-1.5`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <p className="text-[11px] font-semibold text-white leading-tight">{s.title}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">{s.sub}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div
          onClick={() => openRestoreCenter([])}
          className="obsidian-card obsidian-card-hover rounded-2xl p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-cyan-400" />
              <h3 className="font-display font-bold text-sm text-white">Unhide Process Flow</h3>
            </div>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-500/35 font-semibold">
              UNHIDE PROCESS
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              { step: 1, title: 'Authenticate', sub: 'Verify Password', icon: KeyRound, cls: 'text-cyan-300 bg-cyan-500/15' },
              { step: 2, title: 'Select Files', sub: 'Choose Hidden Items', icon: Files, cls: 'text-violet-300 bg-violet-500/15' },
              { step: 3, title: 'Decrypt & Verify', sub: 'GCM + SHA-256', icon: FolderOpen, cls: 'text-amber-300 bg-amber-500/15' },
              { step: 4, title: 'Restored!', sub: 'Safe at Location', icon: CheckCircle2, cls: 'text-emerald-300 bg-emerald-500/15' },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.step} className="rounded-xl bg-[#0D101B]/80 border border-white/6 p-2.5 flex flex-col items-center">
                  <span className="text-[10px] font-bold text-cyan-300 mb-1">0{s.step}</span>
                  <div className={`w-8 h-8 rounded-lg ${s.cls} flex items-center justify-center mb-1.5`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <p className="text-[11px] font-semibold text-white leading-tight">{s.title}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">{s.sub}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Interactive Feature Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          onClick={() => navigate('/settings')}
          className="obsidian-card obsidian-card-hover rounded-2xl p-3.5 flex items-center gap-3 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Military-Grade</p>
            <p className="text-[11px] text-slate-400">AES-256-GCM Active</p>
          </div>
        </button>

        <button
          onClick={togglePrivacyMode}
          className="obsidian-card obsidian-card-hover rounded-2xl p-3.5 flex items-center gap-3 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-violet-500/15 text-violet-300 flex items-center justify-center shrink-0">
            <EyeOff className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Privacy Mode</p>
            <p className="text-[11px] text-slate-400">{privacyMode ? 'Enabled (Blurred)' : 'Click to Mask'}</p>
          </div>
        </button>

        <button
          onClick={() => navigate('/collections')}
          className="obsidian-card obsidian-card-hover rounded-2xl p-3.5 flex items-center gap-3 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-300 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Smart Collections</p>
            <p className="text-[11px] text-slate-400">Organize Your Media</p>
          </div>
        </button>

        <button
          onClick={lockVault}
          className="obsidian-card obsidian-card-hover rounded-2xl p-3.5 flex items-center gap-3 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-300 flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Panic Lock</p>
            <p className="text-[11px] text-slate-400">Instant Lock (Ctrl+L)</p>
          </div>
        </button>

        <button
          onClick={() => navigate('/settings')}
          className="obsidian-card obsidian-card-hover rounded-2xl p-3.5 flex items-center gap-3 text-left col-span-2 sm:col-span-1"
        >
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-300 flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-white">Storage Intelligence</p>
            <p className="text-[11px] text-slate-400">Backup & Quota</p>
          </div>
        </button>
      </div>

      <MediaViewerModal
        items={recentFiles}
        activeIndex={viewerIndex}
        onClose={() => setViewerIndex(-1)}
        onChangeIndex={setViewerIndex}
        onRefresh={refreshVaultData}
      />
    </motion.div>
  );
}
