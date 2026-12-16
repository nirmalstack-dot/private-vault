import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { vaultApi } from '../services/vaultApi';

const VaultContext = createContext(null);

export function VaultProvider({ children }) {
  const [authState, setAuthState] = useState({
    loading: true,
    isSetup: false,
    isUnlocked: false,
    displayName: 'Vault Owner',
    autoLockMinutes: 5,
  });
  const [dashboardData, setDashboardData] = useState(null);
  const [folders, setFolders] = useState([]);
  const [settings, setSettings] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [privacyMode, setPrivacyMode] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);

  // Global modal states
  const [hideModalOpen, setHideModalOpen] = useState(false);
  const [hideInitialPaths, setHideInitialPaths] = useState([]);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restorePreselectIds, setRestorePreselectIds] = useState([]);

  const notify = useCallback((type, title, message = '') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshVaultData = useCallback(async () => {
    try {
      const [dash, folderList, appSettings] = await Promise.all([
        vaultApi.getDashboardStats(),
        vaultApi.listFolders(),
        vaultApi.getSettings(),
      ]);
      setDashboardData(dash);
      setFolders(folderList);
      setSettings(appSettings);
      setPrivacyMode(appSettings.privacy_mode === 'true');
      setRefreshTick((t) => t + 1);
    } catch {
      // May happen if locked
    }
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await vaultApi.authStatus();
      setAuthState({
        loading: false,
        ...status,
      });
      if (status.isUnlocked) {
        await refreshVaultData();
      }
    } catch (err) {
      setAuthState((prev) => ({ ...prev, loading: false }));
      notify('error', 'Initialization Error', err.message);
    }
  }, [notify, refreshVaultData]);

  useEffect(() => {
    loadAuthStatus();
    const unsubLock = vaultApi.onVaultLocked(({ reason }) => {
      setAuthState((prev) => ({ ...prev, isUnlocked: false }));
      setDashboardData(null);
      setHideModalOpen(false);
      setRestoreModalOpen(false);
      if (reason === 'inactivity') {
        notify('info', 'Vault Auto-Locked', 'Session locked automatically due to inactivity.');
      }
    });
    return () => unsubLock();
  }, [loadAuthStatus, notify]);

  // Activity heartbeat on user interaction while unlocked
  useEffect(() => {
    if (!authState.isUnlocked) return;
    let lastSent = 0;
    const bump = () => {
      const now = Date.now();
      if (now - lastSent > 15000) {
        lastSent = now;
        vaultApi.touchActivity().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);
    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
    };
  }, [authState.isUnlocked]);

  const lockVault = useCallback(async () => {
    await vaultApi.lockVault();
    setAuthState((prev) => ({ ...prev, isUnlocked: false }));
    setDashboardData(null);
    setHideModalOpen(false);
    setRestoreModalOpen(false);
  }, []);

  const togglePrivacyMode = useCallback(async () => {
    const next = !privacyMode;
    setPrivacyMode(next);
    try {
      await vaultApi.updateSettings({ privacy_mode: String(next) });
    } catch {
      // ignore
    }
  }, [privacyMode]);

  const openHideCenter = useCallback((initialPaths = []) => {
    setHideInitialPaths(initialPaths);
    setHideModalOpen(true);
  }, []);

  const openRestoreCenter = useCallback((preselectIds = []) => {
    setRestorePreselectIds(preselectIds);
    setRestoreModalOpen(true);
  }, []);

  return (
    <VaultContext.Provider
      value={{
        authState,
        setAuthState,
        loadAuthStatus,
        dashboardData,
        folders,
        settings,
        refreshVaultData,
        refreshTick,
        searchQuery,
        setSearchQuery,
        privacyMode,
        togglePrivacyMode,
        lockVault,
        toasts,
        notify,
        dismissToast,
        hideModalOpen,
        setHideModalOpen,
        hideInitialPaths,
        setHideInitialPaths,
        openHideCenter,
        restoreModalOpen,
        setRestoreModalOpen,
        restorePreselectIds,
        openRestoreCenter,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}
