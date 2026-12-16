import React from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { VaultProvider, useVault } from './context/VaultContext';
import ToastContainer from './components/ToastContainer';
import VaultLayout from './layouts/VaultLayout';
import AuthScreen from './pages/Authentication/AuthScreen';
import DashboardPage from './pages/Dashboard/DashboardPage';
import VaultBrowserView from './components/VaultBrowserView';
import CollectionsPage from './pages/Folders/CollectionsPage';
import SettingsPage from './pages/Settings/SettingsPage';

function VaultRouter() {
  const { authState } = useVault();

  if (authState.loading) {
    return (
      <div className="h-screen w-screen obsidian-ambient flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
        <p className="text-xs text-slate-400">Initializing Encrypted Vault...</p>
      </div>
    );
  }

  if (!authState.isUnlocked) {
    return <AuthScreen />;
  }

  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<VaultLayout />}>
          <Route index element={<DashboardPage />} />
          <Route
            path="vault"
            element={
              <VaultBrowserView
                title="My Vault"
                subtitle="All encrypted & hidden images, videos, and documents protected by AES-256-GCM."
                fileType="all"
              />
            }
          />
          <Route
            path="photos"
            element={
              <VaultBrowserView
                title="Visual Vault — Photos"
                subtitle="Encrypted high-resolution image gallery with zoom & instant preview."
                fileType="image"
              />
            }
          />
          <Route
            path="videos"
            element={
              <VaultBrowserView
                title="Cinema Vault — Videos"
                subtitle="Streaming AES-256-GCM playback with zero unencrypted disk leaks."
                fileType="video"
              />
            }
          />
          <Route
            path="documents"
            element={
              <VaultBrowserView
                title="Document Vault"
                subtitle="Securely encrypted PDF, DOCX, XLSX, and TXT files with safe in-memory preview."
                fileType="document"
              />
            }
          />
          <Route path="collections" element={<CollectionsPage />} />
          <Route
            path="favorites"
            element={
              <VaultBrowserView
                title="Favorites"
                subtitle="Starred private photos, videos, and documents."
                favoritesOnly
              />
            }
          />
          <Route
            path="recent"
            element={
              <VaultBrowserView
                title="Recently Added"
                subtitle="Newest encrypted files imported or hidden in your vault."
                fileType="all"
              />
            }
          />
          <Route
            path="trash"
            element={
              <VaultBrowserView
                title="Vault Trash"
                subtitle="Restore deleted items back into your vault or permanently erase them."
                includeTrashed
                showHideActions={false}
              />
            }
          />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}

export default function App() {
  return (
    <VaultProvider>
      <VaultRouter />
      <ToastContainer />
    </VaultProvider>
  );
}
