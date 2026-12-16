import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Home,
  FolderLock,
  Image,
  Video,
  FileText,
  Layers,
  Heart,
  Clock,
  Trash2,
  Settings,
  Lock,
  Search,
  Bell,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Eye,
  EyeOff,
} from 'lucide-react';
import { PrivateVaultLogo } from '../components/VaultBrandLogo';
import WindowControls from '../components/WindowControls';
import HideCenterModal from '../components/HideCenterModal';
import RestoreCenterModal from '../components/RestoreCenterModal';
import { useVault } from '../context/VaultContext';
import { formatBytes, formatRelativeTime } from '../utils/format';

const NAV_ITEMS = [
  { path: '/', label: 'Overview', icon: Home },
  { path: '/vault', label: 'My Vault', icon: FolderLock },
  { path: '/photos', label: 'Photos', icon: Image },
  { path: '/videos', label: 'Videos', icon: Video },
  { path: '/documents', label: 'Documents', icon: FileText },
  { path: '/collections', label: 'Collections', icon: Layers },
  { path: '/favorites', label: 'Favorites', icon: Heart },
  { path: '/recent', label: 'Recently Added', icon: Clock },
  { path: '/trash', label: 'Trash', icon: Trash2 },
];

export default function VaultLayout() {
  const {
    authState,
    dashboardData,
    settings,
    searchQuery,
    setSearchQuery,
    privacyMode,
    togglePrivacyMode,
    lockVault,
  } = useVault();

  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const searchRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  // Ctrl+K search focus & Ctrl+L panic lock
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockVault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lockVault]);

  const usedBytes = dashboardData?.stats?.totalEncryptedBytes || 0;
  const quotaBytes = dashboardData?.quotaBytes || 25 * 1024 * 1024 * 1024;
  const usedPct = Math.min(100, Math.round((usedBytes / Math.max(1, quotaBytes)) * 100));
  const initials = settings?.user_initials || 'PV';
  const recentActivity = dashboardData?.recentActivity || [];

  const handleSearchChange = (val) => {
    setSearchQuery(val);
    if (val.trim() && location.pathname === '/') {
      navigate('/vault');
    }
  };

  return (
    <div className="h-screen w-screen obsidian-ambient flex overflow-hidden select-none">
      {/* Left Collapsible Sidebar */}
      <aside
        className={`bg-[#10131D]/95 border-r border-white/6 flex flex-col justify-between transition-all duration-200 shrink-0 ${
          collapsed ? 'w-[76px]' : 'w-[244px]'
        }`}
      >
        {/* Top Brand + Nav */}
        <div className="flex flex-col min-h-0 flex-1">
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <PrivateVaultLogo size={38} />
              {!collapsed && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-extrabold text-[15px] text-white tracking-tight truncate">
                      PrivateVault
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                      v1.0.0 Pro
                    </span>
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setCollapsed((c) => !c)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition shrink-0"
              title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          <nav className="px-3 py-2 space-y-1 overflow-y-auto flex-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path);
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  title={collapsed ? item.label : undefined}
                  className={`relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition ${
                    isActive ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/4'
                  } ${collapsed ? 'justify-center' : ''}`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeNavPill"
                      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600/90 shadow-[0_6px_20px_-4px_rgba(139,92,246,0.55)]"
                    />
                  )}
                  <Icon className="w-4 h-4 relative z-10 shrink-0" />
                  {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
                  {!collapsed && item.path === '/trash' && (dashboardData?.stats?.trashCount || 0) > 0 && (
                    <span className="ml-auto relative z-10 text-[10px] px-1.5 py-0.5 rounded-full bg-white/15 text-white">
                      {dashboardData.stats.trashCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Storage & Lock Controls */}
        <div className="p-3 space-y-2.5 border-t border-white/6">
          {!collapsed && (
            <div className="rounded-2xl bg-[#171B29]/90 border border-white/8 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">Storage Usage</span>
                <span className="text-cyan-300 font-bold">{usedPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 via-purple-400 to-cyan-400 transition-all duration-500"
                  style={{ width: `${Math.max(usedBytes > 0 ? 4 : 0, usedPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
              </p>
            </div>
          )}

          {!collapsed && (
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/20 px-3 py-2 flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-emerald-300 leading-tight">Encrypted & Secure</p>
                <p className="text-[10px] text-slate-400 leading-tight">AES-256-GCM</p>
              </div>
            </div>
          )}

          <NavLink
            to="/settings"
            title="Settings"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition ${
                isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5'
              } ${collapsed ? 'justify-center' : ''}`
            }
          >
            <Settings className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </NavLink>

          <button
            onClick={lockVault}
            title="Lock Vault (Ctrl+L)"
            className={`w-full py-2.5 px-3 rounded-xl btn-vault-primary text-white text-[13px] font-semibold flex items-center justify-center gap-2`}
          >
            <Lock className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Lock Vault</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Frameless Header */}
        <header className="h-14 px-5 border-b border-white/6 flex items-center justify-between gap-4 app-drag shrink-0 bg-[#090B12]/60 backdrop-blur-md relative z-30">
          {/* Global Search */}
          <div className="relative w-full max-w-md app-no-drag">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search your files..."
              className="w-full pl-10 pr-16 py-2 rounded-xl obsidian-input text-xs"
            />
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-slate-400 border border-white/8 font-mono">
              Ctrl + K
            </span>
          </div>

          {/* Right Status + Controls */}
          <div className="flex items-center gap-2.5 app-no-drag shrink-0">
            <button
              onClick={togglePrivacyMode}
              title={privacyMode ? 'Disable Privacy Mode (Show Previews)' : 'Enable Privacy Mode (Blur Previews)'}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                privacyMode
                  ? 'bg-violet-500/20 border-violet-500/40 text-violet-200'
                  : 'bg-white/5 border-white/8 text-slate-300 hover:text-white'
              }`}
            >
              {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span className="hidden xl:inline">{privacyMode ? 'Privacy On' : 'Privacy'}</span>
            </button>

            <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#10B981]" />
              <span>Vault Unlocked</span>
            </div>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 border border-white/8 flex items-center justify-center text-slate-300 relative transition"
                title="Recent Security Activity"
              >
                <Bell className="w-4 h-4" />
                {recentActivity.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-cyan-400 absolute top-1.5 right-1.5" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 obsidian-card rounded-2xl p-3 shadow-2xl z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/8">
                    <span className="text-xs font-bold text-white">Security & Activity Feed</span>
                    <button onClick={() => setNotifOpen(false)} className="text-[11px] text-slate-400 hover:text-white">
                      Close
                    </button>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {recentActivity.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">No recent events.</p>
                    ) : (
                      recentActivity.map((act) => (
                        <div key={act.id} className="text-xs p-2 rounded-xl bg-white/4">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-200">{act.action}</span>
                            <span className="text-[10px] text-slate-500">{formatRelativeTime(act.created_at)}</span>
                          </div>
                          {act.file_name && <p className="text-[11px] text-violet-300 truncate">{act.file_name}</p>}
                          {act.details && <p className="text-[11px] text-slate-400 truncate">{act.details}</p>}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Badge */}
            <button
              onClick={() => navigate('/settings')}
              title={authState.displayName}
              className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-cyan-500 text-xs font-bold text-white flex items-center justify-center shadow-[0_0_12px_rgba(139,92,246,0.45)]"
            >
              {initials}
            </button>

            <div className="h-4 w-px bg-white/10 mx-0.5" />
            <WindowControls />
          </div>
        </header>

        {/* Active Page Outlet */}
        <main className="flex-1 overflow-y-auto p-5 lg:p-6">
          <Outlet />
        </main>
      </div>

      {/* Global Hide & Restore Engine Modals */}
      <HideCenterModal />
      <RestoreCenterModal />
    </div>
  );
}
